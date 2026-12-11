import { LocalHashEmbedder } from '../../src/embeddings/local-hash.embedder';
import { tokenize } from '../../src/embeddings/text';

const cosine = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

describe('LocalHashEmbedder', () => {
  const embedder = new LocalHashEmbedder(1024);

  it('returns unit vectors of the configured size, deterministically', async () => {
    const [a, b] = await embedder.embed(['reset my password', 'reset my password'], 'query');
    expect(a).toHaveLength(1024);
    expect(cosine(a, a)).toBeCloseTo(1);
    expect(a).toEqual(b);
  });

  it('scores related text higher than unrelated text', async () => {
    const [q, related, unrelated] = await embedder.embed(
      ['how do I reset my password', 'Forgot password: the reset link is valid for 30 minutes', 'Annual plans are billed up front'],
      'document',
    );
    expect(cosine(q, related)).toBeGreaterThan(cosine(q, unrelated));
  });

  it('returns a zero vector for text with no tokens instead of NaN', async () => {
    const [v] = await embedder.embed(['the and of'], 'query');
    expect(v.every((x) => x === 0)).toBe(true);
  });

  it('tokenize drops stop words and folds simple suffixes', () => {
    expect(tokenize('The backups are restoring')).toEqual(['backup', 'restor']);
  });
});
