import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { MessageParam } from '../llm/llm.types';

export interface StoredConversation {
  id: string;
  customerId: string;
  messages: MessageParam[];
  version: number;
}

@Injectable()
export class ConversationRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async create(customerId: string): Promise<StoredConversation> {
    const { rows } = await this.pool.query<{ id: string }>(
      'INSERT INTO conversations (customer_id) VALUES ($1) RETURNING id',
      [customerId],
    );
    return { id: rows[0].id, customerId, messages: [], version: 0 };
  }

  async find(id: string): Promise<StoredConversation | null> {
    const { rows } = await this.pool.query<{ id: string; customer_id: string; messages: MessageParam[]; version: number }>(
      'SELECT id, customer_id, messages, version FROM conversations WHERE id = $1',
      [id],
    );
    const r = rows[0];
    return r ? { id: r.id, customerId: r.customer_id, messages: r.messages, version: r.version } : null;
  }

  /** Optimistic write: fails (returns false) if another turn saved in between. */
  async save(id: string, messages: MessageParam[], expectedVersion: number): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE conversations SET messages = $2::jsonb, version = version + 1, updated_at = now()
       WHERE id = $1 AND version = $3`,
      [id, JSON.stringify(messages), expectedVersion],
    );
    return (res.rowCount ?? 0) === 1;
  }
}
