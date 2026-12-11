import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/config';
import { LlmProvider, ToolUse, TurnCallbacks, TurnRequest, TurnResult } from './llm.types';
import { contentForReplay } from './replay';

/** Server-side refusal fallback: a declined request is re-run on Anthropic's recommended model. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private readonly logger = new Logger(AnthropicProvider.name);

  constructor(
    private readonly client: Anthropic,
    private readonly config: AppConfig['llm'],
  ) {}

  async runTurn(request: TurnRequest, callbacks: TurnCallbacks, signal?: AbortSignal): Promise<TurnResult> {
    const stream = this.client.beta.messages.stream(
      {
        model: this.config.model,
        max_tokens: this.config.maxTokens,
        // Thinking is always on for this model; effort is the depth control.
        output_config: { effort: this.config.effort },
        // Cache the stable prefix (tools + system + earlier turns) across requests.
        cache_control: { type: 'ephemeral' },
        system: request.system,
        messages: request.messages,
        tools: request.tools,
        tool_choice: { type: 'auto' },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      },
      { signal },
    );

    stream.on('text', (delta) => callbacks.onText(delta));
    stream.on('contentBlock', (block) => {
      if (block.type === 'fallback') callbacks.onFallback?.(block.to.model);
    });

    const message = await stream.finalMessage();
    const fellBack = (message.usage.iterations ?? []).some((it) => it.type === 'fallback_message');
    if (fellBack) this.logger.warn(`request served by fallback model ${message.model}`);

    const toolUses: ToolUse[] = [];
    for (const block of message.content) {
      if (block.type === 'tool_use') toolUses.push({ id: block.id, name: block.name, input: block.input });
    }
    // Tool calls from before a mid-output fallback are not replayed, so don't run them either.
    const content = contentForReplay(message.content);
    const kept = new Set(content.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])));

    return {
      stopReason: message.stop_reason,
      content,
      toolUses: toolUses.filter((t) => kept.has(t.id)),
      model: message.model,
      fellBack,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      },
    };
  }
}
