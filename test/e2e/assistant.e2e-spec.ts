import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { join } from 'node:path';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { migrate } from '../../src/database/migrate';
import { readKbDirectory } from '../../src/seed';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://app:app@localhost:5432/support_test';
const KEY = 'e2e-key';

interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

function parseSse(body: string): SseEvent[] {
  return body
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.startsWith('event:'))
    .map((block) => {
      const [eventLine, dataLine] = block.split('\n');
      return { event: eventLine.slice('event: '.length), data: JSON.parse(dataLine.slice('data: '.length)) };
    });
}

describe('AI support assistant (API + Postgres/pgvector + mock LLM)', () => {
  let app: INestApplication;
  let pool: Pool;

  const chat = (customer: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/chat')
      .set('x-api-key', KEY)
      .set('x-customer-id', customer)
      .send(body)
      .buffer(true)
      .parse((res, cb) => {
        let data = '';
        res.on('data', (c: Buffer) => (data += c.toString()));
        res.on('end', () => cb(null, data));
      });

  const textOf = (events: SseEvent[]) => events.filter((e) => e.event === 'text').map((e) => e.data.delta).join('');

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL, API_KEYS: KEY, LLM_PROVIDER: 'mock', EMBEDDINGS_PROVIDER: 'local' });
    pool = new Pool({ connectionString: DATABASE_URL });
    await migrate(DATABASE_URL, () => undefined);
    await pool.query('TRUNCATE kb_documents, conversations, support_tickets, orders CASCADE');
    await pool.query(
      `INSERT INTO orders (id, customer_id, status, plan) VALUES ('ORD-10042','cust_alice','shipped','Pro annual'), ('ORD-20001','cust_bob','delivered','Starter monthly')`,
    );
    app = configureApp(await NestFactory.create(AppModule, { logger: false }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  describe('knowledge base', () => {
    it('ingests the help-center documents', async () => {
      for (const doc of readKbDirectory(join(__dirname, '../../seed-data/kb'))) {
        const res = await request(app.getHttpServer()).post('/kb/documents').set('x-api-key', KEY).send(doc).expect(200);
        expect(res.body).toMatchObject({ status: 'created' });
        expect(res.body.chunks).toBeGreaterThan(0);
      }
      const list = await request(app.getHttpServer()).get('/kb/documents').set('x-api-key', KEY).expect(200);
      expect(list.body).toHaveLength(8);
    });

    it('skips unchanged documents and replaces changed ones', async () => {
      const doc = { source: 'help/test-doc', title: 'Test', content: '# Test\n\nVersion one.' };
      await request(app.getHttpServer()).post('/kb/documents').set('x-api-key', KEY).send(doc).expect(200);
      const again = await request(app.getHttpServer()).post('/kb/documents').set('x-api-key', KEY).send(doc).expect(200);
      expect(again.body.status).toBe('unchanged');
      const changed = await request(app.getHttpServer())
        .post('/kb/documents')
        .set('x-api-key', KEY)
        .send({ ...doc, content: '# Test\n\nVersion two, with a unique word: zanzibar.' })
        .expect(200);
      expect(changed.body.status).toBe('updated');
      const hits = await request(app.getHttpServer()).get('/kb/search').query({ q: 'zanzibar', k: 1 }).set('x-api-key', KEY).expect(200);
      expect(hits.body[0].source).toBe('help/test-doc');
      await request(app.getHttpServer()).delete(`/kb/documents/${changed.body.id}`).set('x-api-key', KEY).expect(204);
      await request(app.getHttpServer()).delete(`/kb/documents/${changed.body.id}`).set('x-api-key', KEY).expect(404);
    });

    it('finds the right document with hybrid search', async () => {
      const res = await request(app.getHttpServer())
        .get('/kb/search')
        .query({ q: 'my build failed with BLD-104', k: 3 })
        .set('x-api-key', KEY)
        .expect(200);
      expect(res.body[0]).toMatchObject({ source: 'help/deployments' });
      expect(res.body[0].content).toContain('BLD-104');
    });

    it('validates input and requires an API key', async () => {
      await request(app.getHttpServer()).get('/kb/documents').expect(401);
      await request(app.getHttpServer())
        .post('/kb/documents')
        .set('x-api-key', KEY)
        .send({ source: '../../etc/passwd', title: 'x', content: 'y' })
        .expect(400);
      await request(app.getHttpServer()).post('/kb/documents').set('x-api-key', KEY).send({ source: 'a', title: 'b', content: 'c', extra: 1 }).expect(400);
    });
  });

  describe('chat', () => {
    let conversationId: string;

    it('streams an answer that searched the help center and cites a source', async () => {
      const res = await chat('cust_alice', { message: 'How long are daily backups kept on Pro?' }).expect(200);
      expect(res.headers['content-type']).toMatch(/text\/event-stream/);
      const events = parseSse(res.body as string);
      expect(events.map((e) => e.event)).toEqual(['conversation', 'tool_call', 'tool_result', ...events.filter((e) => e.event === 'text').map(() => 'text'), 'sources', 'done']);
      expect(events[1].data).toMatchObject({ name: 'search_knowledge_base' });
      expect(textOf(events)).toMatch(/\[\d+\]$/);
      const sources = events.find((e) => e.event === 'sources')!.data.sources as { source: string }[];
      expect(sources.map((s) => s.source)).toContain('help/databases-and-backups');
      conversationId = events[0].data.id as string;
    });

    it('continues the same conversation and saves the full history', async () => {
      const res = await chat('cust_alice', { conversationId, message: 'Where is ORD-10042?' }).expect(200);
      const events = parseSse(res.body as string);
      expect(textOf(events)).toBe('Order ORD-10042 is currently shipped.');
      const { rows } = await pool.query('SELECT messages, version FROM conversations WHERE id = $1', [conversationId]);
      expect(rows[0].version).toBe(2);
      // user, assistant tool_use, user tool_result, assistant text — twice.
      expect(rows[0].messages).toHaveLength(8);
      const transcript = await request(app.getHttpServer())
        .get(`/chat/conversations/${conversationId}`)
        .set('x-api-key', KEY)
        .set('x-customer-id', 'cust_alice')
        .expect(200);
      expect(transcript.body.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    });

    it("never shows one customer another customer's order or conversation", async () => {
      const res = await chat('cust_bob', { message: 'Where is ORD-10042?' }).expect(200);
      expect(textOf(parseSse(res.body as string))).toContain("couldn't complete that: No order ORD-10042");
      await chat('cust_bob', { conversationId, message: 'hi' }).expect(404);
      await request(app.getHttpServer())
        .get(`/chat/conversations/${conversationId}`)
        .set('x-api-key', KEY)
        .set('x-customer-id', 'cust_bob')
        .expect(404);
    });

    it('opens a support ticket linked to the conversation', async () => {
      const res = await chat('cust_alice', { conversationId, message: 'I want to talk to a human please' }).expect(200);
      expect(textOf(parseSse(res.body as string))).toMatch(/opened support ticket #\d+/);
      const { rows } = await pool.query('SELECT customer_id, conversation_id FROM support_tickets');
      expect(rows).toEqual([{ customer_id: 'cust_alice', conversation_id: conversationId }]);
    });

    it('rejects bad requests before streaming', async () => {
      await chat('cust_alice', { message: '' }).expect(400);
      await chat('bad id!', { message: 'hi' }).expect(400);
      await chat('cust_alice', { conversationId: 'not-a-uuid', message: 'hi' }).expect(400);
      await request(app.getHttpServer()).post('/chat').set('x-customer-id', 'cust_alice').send({ message: 'hi' }).expect(401);
    });
  });

  it('reports health', async () => {
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
  });
});
