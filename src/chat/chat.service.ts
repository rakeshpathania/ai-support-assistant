import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/config';
import { ContentBlockParam, LLM_PROVIDER, LlmProvider, MessageParam } from '../llm/llm.types';
import { Emit } from './chat.events';
import { ConversationRepository, StoredConversation } from './conversation.repository';
import { SYSTEM_PROMPT } from './system-prompt';
import { SourceRegistry, SupportTools } from './tools';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly tools: SupportTools,
    private readonly conversations: ConversationRepository,
  ) {}

  /** Load (and check ownership of) a conversation, or start a new one. Throws before any streaming starts. */
  async open(customerId: string, conversationId?: string): Promise<StoredConversation> {
    if (!conversationId) return this.conversations.create(customerId);
    const conversation = await this.conversations.find(conversationId);
    // Same 404 for "missing" and "someone else's" so ids can't be probed.
    if (!conversation || conversation.customerId !== customerId) throw new NotFoundException('Conversation not found');
    return conversation;
  }

  async transcript(customerId: string, conversationId: string): Promise<{ role: string; text: string }[]> {
    const conversation = await this.open(customerId, conversationId);
    return conversation.messages.flatMap((m) => {
      const text =
        typeof m.content === 'string'
          ? m.content
          : (m.content ?? [])
              .map((b) => (b.type === 'text' ? b.text : ''))
              .join('')
              .trim();
      return text ? [{ role: m.role, text }] : [];
    });
  }

  /**
   * Runs one user turn: the model may call tools any number of times (up to the
   * configured cap) before it answers. Events stream out through emit. The turn
   * is saved only if it finishes cleanly, so a refusal, truncation or abort never
   * leaves a half-finished exchange (for example a tool call with no result) in
   * the stored history.
   */
  async runTurn(conversation: StoredConversation, userText: string, emit: Emit, signal: AbortSignal): Promise<void> {
    const messages: MessageParam[] = [...conversation.messages, { role: 'user', content: userText }];
    const sources = new SourceRegistry();
    const ctx = { customerId: conversation.customerId, conversationId: conversation.id, sources };
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    let toolRounds = 0;
    let answerText = '';

    emit({ type: 'conversation', id: conversation.id });

    try {
      for (;;) {
        const result = await this.llm.runTurn(
          { system: SYSTEM_PROMPT, messages, tools: this.tools.definitions },
          {
            onText: (delta) => {
              answerText += delta;
              emit({ type: 'text', delta });
            },
            onFallback: (model) => emit({ type: 'fallback', model }),
          },
          signal,
        );
        usage.inputTokens += result.usage.inputTokens;
        usage.outputTokens += result.usage.outputTokens;
        usage.cacheReadTokens += result.usage.cacheReadTokens;

        // Check the stop reason before using the content.
        if (result.stopReason === 'refusal') {
          // Any partial output was declined by safety classifiers (after any fallback); discard the turn.
          emit({ type: 'error', code: 'refused', message: 'The assistant could not help with this request.' });
          return;
        }
        if (result.stopReason === 'max_tokens' && result.toolUses.length > 0) {
          // A tool call cut off by the token limit may have truncated input: never run it.
          emit({ type: 'error', code: 'truncated', message: 'The answer was cut off. Please try again.' });
          return;
        }

        if (result.content.length > 0) messages.push({ role: 'assistant', content: result.content });

        if (result.stopReason === 'pause_turn') continue;

        if (result.stopReason === 'tool_use' && result.toolUses.length > 0) {
          if (++toolRounds > this.config.llm.maxToolRounds) {
            emit({ type: 'error', code: 'too_many_tool_calls', message: 'The assistant needed too many steps. Please rephrase.' });
            return;
          }
          const results: ContentBlockParam[] = [];
          for (const call of result.toolUses) {
            emit({ type: 'tool_call', name: call.name, input: call.input });
            const outcome = await this.tools.execute(call.name, call.input, ctx);
            emit({ type: 'tool_result', name: call.name, isError: outcome.isError });
            results.push({ type: 'tool_result', tool_use_id: call.id, content: outcome.content, is_error: outcome.isError });
          }
          messages.push({ role: 'user', content: results });
          continue;
        }

        // end_turn, stop_sequence, or max_tokens on plain text: the answer is complete as far as it goes.
        // Only list the passages the answer actually cites.
        const citedNumbers = new Set([...answerText.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
        const cited = sources.all().filter((s) => citedNumbers.has(s.n));
        if (cited.length) emit({ type: 'sources', sources: cited });
        if (!(await this.conversations.save(conversation.id, messages, conversation.version))) {
          emit({ type: 'error', code: 'conflict', message: 'This conversation was updated elsewhere. Reload and try again.' });
          return;
        }
        emit({ type: 'done', stopReason: result.stopReason, model: result.model, usage });
        return;
      }
    } catch (err) {
      if (signal.aborted || err instanceof Anthropic.APIUserAbortError) {
        emit({ type: 'error', code: 'aborted', message: 'Request cancelled.' });
        return;
      }
      if (err instanceof Anthropic.APIError) {
        this.logger.error(`Claude API error ${err.status ?? ''}: ${err.message}`);
      } else {
        this.logger.error(err instanceof Error ? err.stack : String(err));
      }
      emit({ type: 'error', code: 'upstream_error', message: 'The assistant is unavailable right now. Please try again.' });
    }
  }
}
