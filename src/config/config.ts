export type LlmProviderName = 'anthropic' | 'mock';
export type EmbeddingsProviderName = 'local' | 'voyage';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AppConfig {
  port: number;
  apiKeys: Set<string>;
  databaseUrl: string;
  llm: {
    provider: LlmProviderName;
    model: string;
    effort: Effort;
    maxTokens: number;
    maxToolRounds: number;
  };
  embeddings: {
    provider: EmbeddingsProviderName;
    model: string;
    dimensions: number;
    batchSize: number;
  };
  chunking: { maxChars: number; overlapChars: number };
  retrieval: { topK: number; candidates: number };
  /** Public demo: the help center can't be changed through the API. */
  demoMode: boolean;
}

/** The pgvector column is declared as vector(1024) in the first migration. */
export const EMBEDDING_DIMENSIONS = 1024;

function int(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value) || value < min) {
    throw new Error(`Environment variable ${name} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new Error(`Environment variable ${name} must be one of ${allowed.join(', ')}, got "${raw}"`);
  }
  return raw as T;
}

export function loadConfig(): AppConfig {
  const config: AppConfig = {
    port: int('PORT', 3000),
    apiKeys: new Set(
      (process.env.API_KEYS ?? 'dev-key-1')
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    ),
    databaseUrl: process.env.DATABASE_URL ?? 'postgres://app:app@localhost:5432/support',
    llm: {
      provider: oneOf('LLM_PROVIDER', ['anthropic', 'mock'] as const, 'mock'),
      model: process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5',
      effort: oneOf('LLM_EFFORT', ['low', 'medium', 'high', 'xhigh', 'max'] as const, 'medium'),
      maxTokens: int('LLM_MAX_TOKENS', 4096, 256),
      maxToolRounds: int('LLM_MAX_TOOL_ROUNDS', 6, 1),
    },
    embeddings: {
      provider: oneOf('EMBEDDINGS_PROVIDER', ['local', 'voyage'] as const, 'local'),
      model: process.env.VOYAGE_MODEL ?? 'voyage-3.5',
      dimensions: EMBEDDING_DIMENSIONS,
      batchSize: int('EMBEDDINGS_BATCH_SIZE', 64, 1),
    },
    chunking: {
      maxChars: int('CHUNK_MAX_CHARS', 800, 200),
      overlapChars: int('CHUNK_OVERLAP_CHARS', 120),
    },
    retrieval: {
      topK: int('RETRIEVAL_TOP_K', 5, 1),
      candidates: int('RETRIEVAL_CANDIDATES', 20, 1),
    },
    demoMode: process.env.DEMO_MODE === 'true',
  };
  if (config.chunking.overlapChars >= config.chunking.maxChars) {
    throw new Error('CHUNK_OVERLAP_CHARS must be smaller than CHUNK_MAX_CHARS');
  }
  return config;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
