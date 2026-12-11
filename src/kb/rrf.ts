export interface Ranked<T> {
  item: T;
  score: number;
}

/**
 * Reciprocal Rank Fusion. Each list contributes 1 / (k + rank) for every item it
 * ranks; items are matched by key. k = 60 is the value from the original paper
 * and works well without tuning.
 */
export function reciprocalRankFusion<T>(lists: T[][], key: (item: T) => string, k = 60): Ranked<T>[] {
  const scores = new Map<string, Ranked<T>>();
  for (const list of lists) {
    list.forEach((item, index) => {
      const id = key(item);
      const entry = scores.get(id) ?? { item, score: 0 };
      entry.score += 1 / (k + index + 1);
      scores.set(id, entry);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score);
}
