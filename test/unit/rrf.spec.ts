import { reciprocalRankFusion } from '../../src/kb/rrf';

describe('reciprocalRankFusion', () => {
  it('ranks items found by both lists above items found by one', () => {
    const fused = reciprocalRankFusion([['a', 'b', 'c'], ['c', 'd', 'a']], (x) => x);
    expect(fused.map((r) => r.item).slice(0, 2)).toEqual(['a', 'c']);
    expect(fused).toHaveLength(4);
  });

  it('uses 1 / (k + rank)', () => {
    const [top] = reciprocalRankFusion([['x']], (x) => x, 60);
    expect(top.score).toBeCloseTo(1 / 61);
  });

  it('handles empty lists', () => {
    expect(reciprocalRankFusion([[], []], (x: string) => x)).toEqual([]);
  });
});
