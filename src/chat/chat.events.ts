import type { Source } from './tools';

export type ChatEvent =
  | { type: 'conversation'; id: string }
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; name: string; input: unknown }
  | { type: 'tool_result'; name: string; isError: boolean }
  | { type: 'fallback'; model: string }
  | { type: 'sources'; sources: Source[] }
  | {
      type: 'done';
      stopReason: string | null;
      model: string;
      usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
    }
  | { type: 'error'; code: ChatErrorCode; message: string };

export type ChatErrorCode = 'refused' | 'truncated' | 'too_many_tool_calls' | 'conflict' | 'upstream_error' | 'aborted';

export type Emit = (event: ChatEvent) => void;
