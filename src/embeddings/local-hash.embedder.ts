import { Embedder, EmbeddingPurpose, l2normalize } from './embedder';
import { tokenize } from './text';

/** 32-bit FNV-1a. */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic, offline embedder based on feature hashing of unigrams, bigrams
 * and character trigrams. It has no semantic knowledge, but it lets the whole
 * stack (ingestion, pgvector search, evals, tests) run with no API key and no
 * network. Use EMBEDDINGS_PROVIDER=voyage for real semantic embeddings.
 */
export class LocalHashEmbedder implements Embedder {
  readonly name = 'local-hash';

  constructor(readonly dimensions: number) {}

  embed(texts: string[], _purpose: EmbeddingPurpose): Promise<number[][]> {
    return Promise.resolve(texts.map((t) => this.embedOne(t)));
  }

  private embedOne(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    const add = (feature: string, weight: number): void => {
      const h = fnv1a(feature);
      const index = h % this.dimensions;
      const sign = (h >>> 31) === 0 ? 1 : -1;
      vector[index] += sign * weight;
    };
    const tokens = tokenize(text);
    tokens.forEach((token, i) => {
      add(`u:${token}`, 1);
      if (i > 0) add(`b:${tokens[i - 1]}_${token}`, 0.5);
      if (token.length >= 4) {
        for (let j = 0; j + 3 <= token.length; j++) add(`c:${token.slice(j, j + 3)}`, 0.2);
      }
    });
    return l2normalize(vector);
  }
}
