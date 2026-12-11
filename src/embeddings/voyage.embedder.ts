import { Embedder, EmbeddingPurpose } from './embedder';

interface VoyageResponse {
  data: { embedding: number[]; index: number }[];
}

/**
 * Voyage AI embeddings (Anthropic's recommended embeddings partner; the Claude
 * API has no embeddings endpoint). Needs VOYAGE_API_KEY.
 */
export class VoyageEmbedder implements Embedder {
  readonly name: string;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    readonly dimensions: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.name = `voyage:${model}`;
  }

  async embed(texts: string[], purpose: EmbeddingPurpose): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await this.fetchImpl('https://api.voyageai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        input: texts,
        model: this.model,
        input_type: purpose,
        output_dimension: this.dimensions,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new Error(`Voyage embeddings request failed with HTTP ${res.status}`);
    }
    const body = (await res.json()) as VoyageResponse;
    return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}
