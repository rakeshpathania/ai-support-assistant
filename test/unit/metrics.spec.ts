import { checkAnswer } from '../../evals/answer-metrics';
import { firstRank, summarize } from '../../evals/retrieval-metrics';

describe('eval metrics', () => {
  it('computes hit@k and MRR', () => {
    const report = summarize([
      { question: 'a', expected: 'x', rank: 1 },
      { question: 'b', expected: 'x', rank: 3 },
      { question: 'c', expected: 'x', rank: null },
      { question: 'd', expected: 'x', rank: 5 },
    ]);
    expect(report.hitAt1).toBe(0.25);
    expect(report.hitAt3).toBe(0.5);
    expect(report.hitAt5).toBe(0.75);
    expect(report.mrr).toBeCloseTo((1 + 1 / 3 + 0 + 1 / 5) / 4);
    expect(report.misses.map((m) => m.question)).toEqual(['c', 'd']);
  });

  it('firstRank is 1-based and null when absent', () => {
    expect(firstRank(['a', 'b', 'b'], 'b')).toBe(2);
    expect(firstRank(['a'], 'z')).toBeNull();
  });

  it('checkAnswer looks for a search, a citation and every key fact', () => {
    expect(checkAnswer('Pro is $49 a month [1].', ['search_knowledge_base'], ['$49'])).toEqual({
      searched: true,
      cited: true,
      mentions: true,
      missing: [],
    });
    const bad = checkAnswer('It is   cheap.', [], ['$49', 'cheap']);
    expect(bad).toMatchObject({ searched: false, cited: false, mentions: false, missing: ['$49'] });
  });
});
