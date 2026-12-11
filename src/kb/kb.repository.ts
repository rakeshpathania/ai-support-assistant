import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { toPgVector } from '../embeddings/embedder';
import { Chunk } from './chunker';
import { RetrievedChunk } from './kb.types';

interface ChunkRow {
  chunk_id: string;
  document_id: string;
  source: string;
  title: string;
  heading: string;
  content: string;
  score: number;
}

const toRetrieved = (r: ChunkRow): RetrievedChunk => ({
  chunkId: r.chunk_id,
  documentId: r.document_id,
  source: r.source,
  title: r.title,
  heading: r.heading,
  content: r.content,
  score: Number(r.score),
});

const SELECT = `c.id::text AS chunk_id, d.id AS document_id, d.source, d.title, c.heading, c.content`;

@Injectable()
export class KbRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findHash(source: string): Promise<{ id: string; contentHash: string } | null> {
    const { rows } = await this.pool.query<{ id: string; content_hash: string }>(
      'SELECT id, content_hash FROM kb_documents WHERE source = $1',
      [source],
    );
    return rows[0] ? { id: rows[0].id, contentHash: rows[0].content_hash } : null;
  }

  /** Insert or replace a document and all of its chunks in one transaction. */
  async upsertDocument(
    doc: { source: string; title: string; contentHash: string },
    chunks: Chunk[],
    embeddings: number[][],
  ): Promise<string> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO kb_documents (source, title, content_hash) VALUES ($1, $2, $3)
         ON CONFLICT (source) DO UPDATE SET title = EXCLUDED.title, content_hash = EXCLUDED.content_hash, updated_at = now()
         RETURNING id`,
        [doc.source, doc.title, doc.contentHash],
      );
      const id = rows[0].id;
      await client.query('DELETE FROM kb_chunks WHERE document_id = $1', [id]);
      if (chunks.length) {
        await client.query(
          `INSERT INTO kb_chunks (document_id, ordinal, heading, content, embedding)
           SELECT $1, t.ordinal, t.heading, t.content, t.embedding::vector
           FROM unnest($2::int[], $3::text[], $4::text[], $5::text[]) AS t(ordinal, heading, content, embedding)`,
          [
            id,
            chunks.map((_, i) => i),
            chunks.map((c) => c.heading),
            chunks.map((c) => c.content),
            embeddings.map(toPgVector),
          ],
        );
      }
      await client.query('COMMIT');
      return id;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteDocument(id: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM kb_documents WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async listDocuments(): Promise<{ id: string; source: string; title: string; chunks: number; updatedAt: string }[]> {
    const { rows } = await this.pool.query<{ id: string; source: string; title: string; chunks: string; updated_at: Date }>(
      `SELECT d.id, d.source, d.title, count(c.id) AS chunks, d.updated_at
       FROM kb_documents d LEFT JOIN kb_chunks c ON c.document_id = d.id
       GROUP BY d.id ORDER BY d.title`,
    );
    return rows.map((r) => ({
      id: r.id,
      source: r.source,
      title: r.title,
      chunks: Number(r.chunks),
      updatedAt: r.updated_at.toISOString(),
    }));
  }

  async vectorSearch(embedding: number[], limit: number): Promise<RetrievedChunk[]> {
    const { rows } = await this.pool.query<ChunkRow>(
      `SELECT ${SELECT}, 1 - (c.embedding <=> $1::vector) AS score
       FROM kb_chunks c JOIN kb_documents d ON d.id = c.document_id
       ORDER BY c.embedding <=> $1::vector
       LIMIT $2`,
      [toPgVector(embedding), limit],
    );
    return rows.map(toRetrieved);
  }

  async keywordSearch(query: string, limit: number): Promise<RetrievedChunk[]> {
    // websearch_to_tsquery ANDs terms; fall back to OR so a long question still matches.
    const { rows } = await this.pool.query<ChunkRow>(
      `WITH q AS (
         SELECT replace(websearch_to_tsquery('english', $1)::text, ' & ', ' | ')::tsquery AS query
       )
       SELECT ${SELECT}, ts_rank_cd(c.tsv, q.query) AS score
       FROM kb_chunks c JOIN kb_documents d ON d.id = c.document_id, q
       WHERE c.tsv @@ q.query
       ORDER BY score DESC
       LIMIT $2`,
      [query, limit],
    );
    return rows.map(toRetrieved);
  }
}
