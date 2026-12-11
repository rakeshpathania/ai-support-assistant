export interface RetrievalCaseResult {
  question: string;
  expected: string;
  /** 1-based rank of the first chunk from the expected document, or null if it was not retrieved. */
  rank: number | null;
}

export interface RetrievalReport {
  cases: number;
  hitAt1: number;
  hitAt3: number;
  hitAt5: number;
  mrr: number;
  misses: RetrievalCaseResult[];
}

export function firstRank(retrievedSources: string[], expected: string): number | null {
  const index = retrievedSources.indexOf(expected);
  return index === -1 ? null : index + 1;
}

export function summarize(results: RetrievalCaseResult[]): RetrievalReport {
  const n = results.length || 1;
  const hit = (k: number) => results.filter((r) => r.rank !== null && r.rank <= k).length / n;
  return {
    cases: results.length,
    hitAt1: hit(1),
    hitAt3: hit(3),
    hitAt5: hit(5),
    mrr: results.reduce((sum, r) => sum + (r.rank ? 1 / r.rank : 0), 0) / n,
    misses: results.filter((r) => r.rank === null || r.rank > 3),
  };
}
