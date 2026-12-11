import { SourceRegistry, SupportTools } from '../../src/chat/tools';
import { KbService } from '../../src/kb/kb.service';
import { RetrievedChunk } from '../../src/kb/kb.types';
import { SupportRepository } from '../../src/support/support.repository';

const chunk = (id: string, title: string): RetrievedChunk => ({
  chunkId: id,
  documentId: 'd',
  source: `help/${id}`,
  title,
  heading: 'Section',
  content: `Content of ${title}.`,
  score: 1,
});

function setup() {
  const kb = { search: jest.fn(async () => [chunk('1', 'Billing'), chunk('2', 'Refunds')]) } as unknown as KbService;
  const support = {
    findOrder: jest.fn(async (customerId: string, orderId: string) =>
      customerId === 'cust_alice' && orderId === 'ORD-10042' ? { orderId, status: 'shipped' } : null,
    ),
    createTicket: jest.fn(async () => 77),
  } as unknown as SupportRepository;
  const tools = new SupportTools(kb, support);
  const ctx = { customerId: 'cust_alice', conversationId: 'conv', sources: new SourceRegistry() };
  return { tools, kb, support, ctx };
}

describe('SupportTools', () => {
  it('publishes JSON-schema tool definitions with eager input streaming', () => {
    const { tools } = setup();
    expect(tools.definitions.map((d) => d.name)).toEqual(['search_knowledge_base', 'get_order_status', 'create_support_ticket']);
    for (const d of tools.definitions) {
      expect(d.input_schema.type).toBe('object');
      expect(d).toMatchObject({ eager_input_streaming: true });
      expect(d.input_schema).not.toHaveProperty('$schema');
    }
  });

  it('numbers search results and keeps numbers stable across searches', async () => {
    const { tools, ctx } = setup();
    const first = await tools.execute('search_knowledge_base', { query: 'refund policy' }, ctx);
    expect(first.content).toContain('[1] Billing > Section');
    expect(first.content).toContain('[2] Refunds > Section');
    await tools.execute('search_knowledge_base', { query: 'refunds again' }, ctx);
    expect(ctx.sources.all().map((s) => s.n)).toEqual([1, 2]);
  });

  it('rejects invalid input before running anything', async () => {
    const { tools, ctx, support } = setup();
    const out = await tools.execute('get_order_status', { orderId: "ORD-1; DROP TABLE orders" }, ctx);
    expect(out.isError).toBe(true);
    expect(out.content).toMatch(/^Invalid input: orderId/);
    expect(support.findOrder).not.toHaveBeenCalled();
  });

  it('scopes order lookups to the current customer', async () => {
    const { tools, ctx } = setup();
    expect((await tools.execute('get_order_status', { orderId: 'ORD-10042' }, ctx)).isError).toBe(false);
    const other = await tools.execute('get_order_status', { orderId: 'ORD-10042' }, { ...ctx, customerId: 'cust_bob' });
    expect(other).toEqual({ isError: true, content: "No order ORD-10042 was found on this customer's account." });
  });

  it('creates tickets for the current customer and conversation', async () => {
    const { tools, ctx, support } = setup();
    const out = await tools.execute('create_support_ticket', { subject: 'Domain stuck', summary: 'Pending for 3 hours', priority: 'high' }, ctx);
    expect(JSON.parse(out.content)).toEqual({ ticketId: 77, status: 'open' });
    expect(support.createTicket).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cust_alice', conversationId: 'conv', priority: 'high' }));
  });

  it('reports unknown tools and tool crashes as errors', async () => {
    const { tools, ctx, kb } = setup();
    expect((await tools.execute('rm_rf', {}, ctx)).isError).toBe(true);
    (kb.search as jest.Mock).mockRejectedValueOnce(new Error('db down'));
    const out = await tools.execute('search_knowledge_base', { query: 'anything' }, ctx);
    expect(out.isError).toBe(true);
    expect(out.content).not.toContain('db down');
  });
});
