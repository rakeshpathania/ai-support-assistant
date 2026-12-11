import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/config';
import { EMBEDDER, Embedder } from './embedder';
import { LocalHashEmbedder } from './local-hash.embedder';
import { VoyageEmbedder } from './voyage.embedder';

export function createEmbedder(config: AppConfig): Embedder {
  const { provider, model, dimensions } = config.embeddings;
  if (provider === 'voyage') {
    const key = process.env.VOYAGE_API_KEY;
    if (!key) throw new Error('EMBEDDINGS_PROVIDER=voyage needs VOYAGE_API_KEY');
    return new VoyageEmbedder(key, model, dimensions);
  }
  return new LocalHashEmbedder(dimensions);
}

@Global()
@Module({
  providers: [{ provide: EMBEDDER, inject: [APP_CONFIG], useFactory: createEmbedder }],
  exports: [EMBEDDER],
})
export class EmbeddingsModule {}
