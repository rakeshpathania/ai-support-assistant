import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Pool } from 'pg';
import { ConfigModule } from './config/config.module';
import { DatabaseModule, PG_POOL } from './database/database.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { KbModule } from './kb/kb.module';
import { KbService } from './kb/kb.service';

@Module({ imports: [ConfigModule, DatabaseModule, EmbeddingsModule, KbModule] })
class SeedModule {}

/** Demo orders for two fictional customers, so the order tool has something to find. */
const ORDERS = [
  ['ORD-10042', 'cust_alice', 'shipped', 'Pro annual', 'UPS', '1Z999AA10123456784'],
  ['ORD-10043', 'cust_alice', 'processing', 'Business monthly', null, null],
  ['ORD-20001', 'cust_bob', 'delivered', 'Starter monthly', 'DHL', 'JD014600006281230704'],
] as const;

export function readKbDirectory(dir: string): { source: string; title: string; content: string }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((file) => {
      const content = readFileSync(join(dir, file), 'utf8');
      const title = /^#\s+(.+)$/m.exec(content)?.[1].trim() ?? basename(file, '.md');
      return { source: `help/${basename(file, '.md')}`, title, content };
    });
}

export async function seed(dir = process.env.SEED_DIR ?? join(process.cwd(), 'seed-data', 'kb')): Promise<void> {
  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error', 'warn'] });
  try {
    const kb = app.get(KbService);
    for (const doc of readKbDirectory(dir)) {
      const result = await kb.ingest(doc);
      console.log(`${result.status.padEnd(9)} ${doc.source}${result.chunks >= 0 ? ` (${result.chunks} chunks)` : ''}`);
    }
    const pool = app.get<Pool>(PG_POOL);
    for (const [id, customer, status, plan, carrier, tracking] of ORDERS) {
      await pool.query(
        `INSERT INTO orders (id, customer_id, status, plan, carrier, tracking_ref) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO NOTHING`,
        [id, customer, status, plan, carrier, tracking],
      );
    }
    console.log(`orders ready (${ORDERS.length})`);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  seed().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
