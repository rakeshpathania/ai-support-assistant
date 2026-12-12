import { AppConfig } from '../../src/config/config';

export function testConfig(overrides: Partial<AppConfig['llm']> = {}): AppConfig {
  return {
    port: 0,
    apiKeys: new Set(['k']),
    databaseUrl: 'postgres://unused',
    llm: { provider: 'mock', model: 'claude-opus-5-5', effort: 'medium', maxTokens: 1024, maxToolRounds: 3, ...overrides },
    embeddings: { provider: 'local', model: 'voyage-3.5', dimensions: 1024, batchSize: 8 },
    chunking: { maxChars: 800, overlapChars: 120 },
    retrieval: { topK: 5, candidates: 20 },
    demoMode: false,
  };
}
