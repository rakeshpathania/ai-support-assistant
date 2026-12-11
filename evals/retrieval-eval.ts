/**
 * Retrieval eval: for each golden question, is a chunk from the document that
 * answers it among the top results? Runs fully offline with the local embedder,
 * so CI runs it on every push and fails if quality drops below the threshold.
 *
 *   npm run eval:retrieval            # needs a migrated + seeded database
 *   EVAL_MIN_HIT_AT_5=0.9 npm run eval:retrieval
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../src/config/config.module';
import { DatabaseModule } from '../src/database/database.module';
import { EmbeddingsModule } from '../src/embeddings/embeddings.module';
import { EMBEDDER, Embedder } from '../src/embeddings/embedder';
import { KbModule } from '../src/kb/kb.module';
import { KbRepository } from '../src/kb/kb.repository';
import { KbService } from '../src/kb/kb.service';
import { loadGolden } from './golden';
import { firstRank, RetrievalCaseResult, summarize } from './retrieval-metrics';

@Module({ imports: [ConfigModule, DatabaseModule, EmbeddingsModule, KbModule] })
class EvalModule {}

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;

async function main(): Promise<void> {
  const minHitAt5 = Number(process.env.EVAL_MIN_HIT_AT_5 ?? '0.9');
  const app = await NestFactory.createApplicationContext(EvalModule, { logger: ['error'] });
  try {
    const kb = app.get(KbService);
    const repo = app.get(KbRepository);
    const embedder = app.get<Embedder>(EMBEDDER);
    const golden = loadGolden();
    const line = (label: string, r: ReturnType<typeof summarize>): string =>
      `${label.padEnd(8)} hit@1 ${pct(r.hitAt1)}  hit@3 ${pct(r.hitAt3)}  hit@5 ${pct(r.hitAt5)}  MRR ${r.mrr.toFixed(3)}`;

    // Each retriever on its own, to show what the hybrid adds.
    const dense: RetrievalCaseResult[] = [];
    const sparse: RetrievalCaseResult[] = [];
    const results: RetrievalCaseResult[] = [];
    for (const c of golden) {
      const [vector] = await embedder.embed([c.question], 'query');
      const rank = (chunks: { source: string }[]) => firstRank(chunks.map((r) => r.source), c.expectedSource);
      dense.push({ question: c.question, expected: c.expectedSource, rank: rank(await repo.vectorSearch(vector, 5)) });
      sparse.push({ question: c.question, expected: c.expectedSource, rank: rank(await repo.keywordSearch(c.question, 5)) });
      results.push({ question: c.question, expected: c.expectedSource, rank: rank(await kb.search(c.question, 5)) });
    }
    const report = summarize(results);
    console.log(`${golden.length} golden questions, embeddings: ${embedder.name}`);
    console.log(line('vector', summarize(dense)));
    console.log(line('keyword', summarize(sparse)));
    console.log(line('hybrid', report));
    for (const miss of report.misses) {
      console.log(`  ${miss.rank === null ? 'MISS ' : `rank ${miss.rank}`}  ${miss.question}  (expected ${miss.expected})`);
    }
    if (report.hitAt5 < minHitAt5) {
      console.error(`hit@5 ${pct(report.hitAt5)} is below the threshold ${pct(minHitAt5)}`);
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

void main();
