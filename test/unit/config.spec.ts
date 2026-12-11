import { loadConfig } from '../../src/config/config';

describe('loadConfig', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('defaults to the offline providers and claude-opus-5-5 at medium effort', () => {
    delete process.env.LLM_PROVIDER;
    delete process.env.EMBEDDINGS_PROVIDER;
    delete process.env.ANTHROPIC_MODEL;
    delete process.env.LLM_EFFORT;
    const c = loadConfig();
    expect(c.llm).toMatchObject({ provider: 'mock', model: 'claude-opus-5-5', effort: 'medium' });
    expect(c.embeddings).toMatchObject({ provider: 'local', dimensions: 1024 });
  });

  it('rejects unknown providers and bad numbers', () => {
    process.env.LLM_PROVIDER = 'openai';
    expect(() => loadConfig()).toThrow(/LLM_PROVIDER/);
    process.env.LLM_PROVIDER = 'mock';
    process.env.LLM_MAX_TOKENS = '10';
    expect(() => loadConfig()).toThrow(/LLM_MAX_TOKENS/);
  });

  it('rejects an overlap as large as the chunk', () => {
    process.env.CHUNK_MAX_CHARS = '300';
    process.env.CHUNK_OVERLAP_CHARS = '300';
    expect(() => loadConfig()).toThrow(/OVERLAP/);
  });
});
