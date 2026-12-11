import { VoyageEmbedder } from '../../src/embeddings/voyage.embedder';

describe('VoyageEmbedder', () => {
  it('sends input_type and dimensions, and returns vectors in input order', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] }),
    }));
    const embedder = new VoyageEmbedder('test-key', 'voyage-3.5', 2, fetchMock as unknown as typeof fetch);
    expect(await embedder.embed(['a', 'b'], 'query')).toEqual([[1, 0], [0, 1]]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ input: ['a', 'b'], model: 'voyage-3.5', input_type: 'query', output_dimension: 2 });
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
  });

  it('does not leak the response body into the error', async () => {
    const fetchMock = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    const embedder = new VoyageEmbedder('k', 'voyage-3.5', 2, fetchMock as unknown as typeof fetch);
    await expect(embedder.embed(['a'], 'document')).rejects.toThrow('HTTP 401');
  });

  it('skips the request for an empty batch', async () => {
    const fetchMock = jest.fn();
    expect(await new VoyageEmbedder('k', 'm', 2, fetchMock as unknown as typeof fetch).embed([], 'document')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
