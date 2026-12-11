import { EventEmitter } from 'node:events';
import type Anthropic from '@anthropic-ai/sdk';
import { AnthropicProvider } from '../../src/llm/anthropic.provider';
import { testConfig } from './helpers';

function fakeClient(message: unknown, emit: (stream: EventEmitter) => void = () => undefined) {
  const calls: { body: Record<string, unknown>; options: unknown }[] = [];
  const client = {
    beta: {
      messages: {
        stream: (body: Record<string, unknown>, options: unknown) => {
          calls.push({ body, options });
          const stream = new EventEmitter() as EventEmitter & { finalMessage(): Promise<unknown> };
          stream.finalMessage = async () => {
            emit(stream);
            return message;
          };
          return stream;
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const baseMessage = {
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: 'hello', citations: null }],
  usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, iterations: null },
};

describe('AnthropicProvider', () => {
  it('sends the model, effort, caching, refusal fallbacks and tools', async () => {
    const { client, calls } = fakeClient(baseMessage);
    const provider = new AnthropicProvider(client, testConfig({ effort: 'high', maxTokens: 2048 }).llm);
    const tools = [{ name: 't', input_schema: { type: 'object' as const }, eager_input_streaming: true }];
    const signal = new AbortController().signal;
    await provider.runTurn({ system: 'sys', messages: [{ role: 'user', content: 'hi' }], tools }, { onText: () => undefined }, signal);

    expect(calls[0].body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 2048,
      output_config: { effort: 'high' },
      cache_control: { type: 'ephemeral' },
      system: 'sys',
      tools,
      tool_choice: { type: 'auto' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    // Thinking is always on for this model, and must not be configured as disabled.
    expect(calls[0].body).not.toHaveProperty('thinking');
    expect(calls[0].options).toEqual({ signal });
  });

  it('forwards text deltas and reports usage', async () => {
    const { client } = fakeClient(baseMessage, (s) => {
      s.emit('text', 'hel', 'hel');
      s.emit('text', 'lo', 'hello');
    });
    const deltas: string[] = [];
    const result = await new AnthropicProvider(client, testConfig().llm).runTurn(
      { system: '', messages: [], tools: [] },
      { onText: (d) => deltas.push(d) },
    );
    expect(deltas).toEqual(['hel', 'lo']);
    expect(result).toMatchObject({ stopReason: 'end_turn', fellBack: false, usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 80 } });
  });

  it('after a mid-output fallback, only runs tool calls made after the boundary', async () => {
    const fallbackBlock = { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' }, trigger: {} };
    const { client } = fakeClient(
      {
        ...baseMessage,
        model: 'claude-opus-4-8',
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'before', name: 'search_knowledge_base', input: {} },
          fallbackBlock,
          { type: 'tool_use', id: 'after', name: 'search_knowledge_base', input: { query: 'x' } },
        ],
        usage: { ...baseMessage.usage, iterations: [{ type: 'message' }, { type: 'fallback_message' }] },
      },
      (s) => s.emit('contentBlock', fallbackBlock),
    );
    const fallbacks: string[] = [];
    const result = await new AnthropicProvider(client, testConfig().llm).runTurn(
      { system: '', messages: [], tools: [] },
      { onText: () => undefined, onFallback: (m) => fallbacks.push(m) },
    );
    expect(fallbacks).toEqual(['claude-opus-4-8']);
    expect(result.fellBack).toBe(true);
    expect(result.toolUses.map((t) => t.id)).toEqual(['after']);
    expect(result.content.map((b) => b.type)).toEqual(['fallback', 'tool_use']);
  });
});
