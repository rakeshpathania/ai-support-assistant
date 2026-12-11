import { ContentBlockParam, LlmProvider, MessageParam, ToolUse, TurnCallbacks, TurnRequest, TurnResult } from './llm.types';

let counter = 0;
const nextId = (): string => `toolu_mock_${(++counter).toString(36)}`;

function lastUserContent(messages: MessageParam[]): ContentBlockParam[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return [];
  return typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content;
}

function toolResultText(block: ContentBlockParam): string {
  if (block.type !== 'tool_result') return '';
  if (typeof block.content === 'string') return block.content;
  return (block.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');
}

/**
 * Deterministic stand-in for the LLM. It follows the same protocol as the real
 * provider (tool_use -> tool_result -> answer), so the chat loop, SSE stream,
 * persistence and tools are exercised in tests and offline demos without an API key.
 * It does not try to be clever: it routes on simple patterns and quotes the
 * first retrieved passage.
 */
export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';

  async runTurn(request: TurnRequest, callbacks: TurnCallbacks): Promise<TurnResult> {
    const content = lastUserContent(request.messages);
    const results = content.filter((b) => b.type === 'tool_result');

    if (results.length === 0) {
      const text = content.map((b) => (b.type === 'text' ? b.text : '')).join(' ');
      return this.callTool(this.route(text));
    }
    return this.answer(this.compose(request.messages, results), callbacks);
  }

  private route(text: string): ToolUse {
    const order = /\bORD-\d{4,10}\b/i.exec(text);
    if (order) return { id: nextId(), name: 'get_order_status', input: { orderId: order[0].toUpperCase() } };
    if (/\b(ticket|human|escalate|talk to (an? )?(agent|person))\b/i.test(text)) {
      return {
        id: nextId(),
        name: 'create_support_ticket',
        input: { subject: text.slice(0, 80), summary: text.slice(0, 500), priority: 'normal' },
      };
    }
    return { id: nextId(), name: 'search_knowledge_base', input: { query: text.slice(0, 500) } };
  }

  private toolNameFor(messages: MessageParam[], toolUseId: string): string | undefined {
    for (const m of messages) {
      if (m.role !== 'assistant' || typeof m.content === 'string') continue;
      for (const b of m.content) if (b.type === 'tool_use' && b.id === toolUseId) return b.name;
    }
    return undefined;
  }

  private compose(messages: MessageParam[], results: ContentBlockParam[]): string {
    const parts: string[] = [];
    for (const block of results) {
      if (block.type !== 'tool_result') continue;
      const text = toolResultText(block);
      if (block.is_error) {
        parts.push(`Sorry, I couldn't complete that: ${text}`);
        continue;
      }
      switch (this.toolNameFor(messages, block.tool_use_id)) {
        case 'search_knowledge_base': {
          const first = /^\[(\d+)\][^\n]*\n([\s\S]*?)(?:\n\n\[\d+\]|$)/m.exec(text);
          if (!first) {
            parts.push("I couldn't find that in our help center. I can open a support ticket for you if you'd like.");
          } else {
            const sentence = first[2].trim().split(/(?<=[.!?])\s/)[0];
            parts.push(`${sentence} [${first[1]}]`);
          }
          break;
        }
        case 'get_order_status': {
          const order = JSON.parse(text) as { orderId: string; status: string };
          parts.push(`Order ${order.orderId} is currently ${order.status}.`);
          break;
        }
        case 'create_support_ticket': {
          const ticket = JSON.parse(text) as { ticketId: number };
          parts.push(`I've opened support ticket #${ticket.ticketId}. Our team will reply by email.`);
          break;
        }
        default:
          parts.push(text);
      }
    }
    return parts.join(' ');
  }

  private callTool(tool: ToolUse): TurnResult {
    return {
      stopReason: 'tool_use',
      content: [{ type: 'tool_use', id: tool.id, name: tool.name, input: tool.input as Record<string, unknown> }],
      toolUses: [tool],
      model: 'mock',
      fellBack: false,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    };
  }

  private answer(text: string, callbacks: TurnCallbacks): TurnResult {
    for (const piece of text.match(/\S+\s*/g) ?? []) callbacks.onText(piece);
    return {
      stopReason: 'end_turn',
      content: [{ type: 'text', text }],
      toolUses: [],
      model: 'mock',
      fellBack: false,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    };
  }
}
