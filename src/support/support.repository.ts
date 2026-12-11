import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';

export interface OrderStatus {
  orderId: string;
  status: string;
  plan: string;
  carrier: string | null;
  trackingRef: string | null;
  updatedAt: string;
}

@Injectable()
export class SupportRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Scoped to the customer: a customer can never read someone else's order. */
  async findOrder(customerId: string, orderId: string): Promise<OrderStatus | null> {
    const { rows } = await this.pool.query<{
      id: string;
      status: string;
      plan: string;
      carrier: string | null;
      tracking_ref: string | null;
      updated_at: Date;
    }>('SELECT id, status, plan, carrier, tracking_ref, updated_at FROM orders WHERE id = $1 AND customer_id = $2', [
      orderId,
      customerId,
    ]);
    const r = rows[0];
    return r
      ? {
          orderId: r.id,
          status: r.status,
          plan: r.plan,
          carrier: r.carrier,
          trackingRef: r.tracking_ref,
          updatedAt: r.updated_at.toISOString(),
        }
      : null;
  }

  async createTicket(input: {
    customerId: string;
    conversationId: string;
    subject: string;
    summary: string;
    priority: string;
  }): Promise<number> {
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO support_tickets (customer_id, conversation_id, subject, summary, priority)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.customerId, input.conversationId, input.subject, input.summary, input.priority],
    );
    return Number(rows[0].id);
  }

  async ticketsFor(customerId: string): Promise<{ id: number; subject: string; priority: string; status: string }[]> {
    const { rows } = await this.pool.query<{ id: string; subject: string; priority: string; status: string }>(
      'SELECT id, subject, priority, status FROM support_tickets WHERE customer_id = $1 ORDER BY id',
      [customerId],
    );
    return rows.map((r) => ({ ...r, id: Number(r.id) }));
  }
}
