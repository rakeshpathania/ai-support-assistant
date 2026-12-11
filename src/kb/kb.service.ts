import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config/config';
import { EMBEDDER, Embedder } from '../embeddings/embedder';
import { chunkMarkdown } from './chunker';
import { KbRepository } from './kb.repository';
import { RetrievedChunk } from './kb.types';
import { reciprocalRankFusion } from './rrf';

export interface IngestInput {
  source: string;
  title: string;
  content: string;
}

export interface IngestResult {
  id: string;
  chunks: number;
  status: 'created' | 'updated' | 'unchanged';
}

@Injectable()
export class KbService {
  constructor(
    private readonly repo: KbRepository,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async ingest(input: IngestInput): Promise<IngestResult> {
    // The embedder name is part of the hash so switching providers re-embeds on the next ingest.
    const contentHash = createHash('sha256')
      .update(`${this.embedder.name}\n${input.title}\n${input.content}`)
      .digest('hex');
    const existing = await this.repo.findHash(input.source);
    if (existing?.contentHash === contentHash) {
      return { id: existing.id, chunks: -1, status: 'unchanged' };
    }

    const chunks = chunkMarkdown(input.content, this.config.chunking);
    // Embed the heading with the body: it carries most of the topic signal.
    const texts = chunks.map((c) => `${input.title}\n${c.heading}\n${c.content}`);
    const embeddings: number[][] = [];
    for (let i = 0; i < texts.length; i += this.config.embeddings.batchSize) {
      embeddings.push(...(await this.embedder.embed(texts.slice(i, i + this.config.embeddings.batchSize), 'document')));
    }
    const id = await this.repo.upsertDocument({ source: input.source, title: input.title, contentHash }, chunks, embeddings);
    return { id, chunks: chunks.length, status: existing ? 'updated' : 'created' };
  }

  /**
   * Hybrid retrieval: dense vector search and Postgres full-text search, merged
   * with Reciprocal Rank Fusion. Keyword search catches exact terms (error codes,
   * plan names) that embeddings blur; vectors catch paraphrases.
   */
  async search(query: string, topK = this.config.retrieval.topK): Promise<RetrievedChunk[]> {
    const candidates = Math.max(topK, this.config.retrieval.candidates);
    const [embedding] = await this.embedder.embed([query], 'query');
    const [dense, sparse] = await Promise.all([
      this.repo.vectorSearch(embedding, candidates),
      this.repo.keywordSearch(query, candidates),
    ]);
    return reciprocalRankFusion([dense, sparse], (c) => c.chunkId)
      .slice(0, topK)
      .map(({ item, score }) => ({ ...item, score }));
  }

  listDocuments() {
    return this.repo.listDocuments();
  }

  deleteDocument(id: string): Promise<boolean> {
    return this.repo.deleteDocument(id);
  }
}
