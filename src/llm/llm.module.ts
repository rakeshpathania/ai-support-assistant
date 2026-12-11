import Anthropic from '@anthropic-ai/sdk';
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/config';
import { AnthropicProvider } from './anthropic.provider';
import { LLM_PROVIDER, LlmProvider } from './llm.types';
import { MockLlmProvider } from './mock.provider';

export function createLlmProvider(config: AppConfig): LlmProvider {
  if (config.llm.provider === 'anthropic') {
    // Reads ANTHROPIC_API_KEY (or a profile from `ant auth login`) from the environment.
    const client = new Anthropic({ maxRetries: 2, timeout: 120_000 });
    return new AnthropicProvider(client, config.llm);
  }
  return new MockLlmProvider();
}

@Global()
@Module({
  providers: [{ provide: LLM_PROVIDER, inject: [APP_CONFIG], useFactory: createLlmProvider }],
  exports: [LLM_PROVIDER],
})
export class LlmModule {}
