import type Anthropic from '@anthropic-ai/sdk';

export type MessageParam = Anthropic.Beta.BetaMessageParam;
export type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;
export type ToolDefinition = Anthropic.Beta.BetaTool;

export interface ToolUse {
  id: string;
  name: string;
  /** Raw, unvalidated input as the model produced it. Validate before running. */
  input: unknown;
}

export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export interface TurnResult {
  stopReason: string | null;
  /** Assistant content ready to append to the history, unchanged except where replay rules require it. */
  content: ContentBlockParam[];
  toolUses: ToolUse[];
  /** Model that produced the final message (differs from the requested one after a fallback). */
  model: string;
  fellBack: boolean;
  usage: TurnUsage;
}

export interface TurnRequest {
  system: string;
  messages: MessageParam[];
  tools: ToolDefinition[];
}

export interface TurnCallbacks {
  onText(delta: string): void;
  onFallback?(toModel: string): void;
}

export interface LlmProvider {
  readonly name: string;
  runTurn(request: TurnRequest, callbacks: TurnCallbacks, signal?: AbortSignal): Promise<TurnResult>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
