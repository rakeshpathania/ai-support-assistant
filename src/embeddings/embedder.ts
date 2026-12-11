export type EmbeddingPurpose = 'document' | 'query';

export interface Embedder {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[], purpose: EmbeddingPurpose): Promise<number[][]>;
}

export const EMBEDDER = Symbol('EMBEDDER');

export function l2normalize(vector: number[]): number[] {
  let sum = 0;
  for (const v of vector) sum += v * v;
  const norm = Math.sqrt(sum);
  return norm === 0 ? vector : vector.map((v) => v / norm);
}

/** pgvector accepts the text form "[0.1,0.2,...]". */
export function toPgVector(vector: number[]): string {
  return `[${vector.join(',')}]`;
}
