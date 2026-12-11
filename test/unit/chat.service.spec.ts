import { ChatEvent } from '../../src/chat/chat.events';
import { ChatService } from '../../src/chat/chat.service';
import { ConversationRepository, StoredConversation } from '../../src/chat/conversation.repository';
import { SupportTools, ToolOutcome } from '../../src/chat/tools';
import { LlmProvider, MessageParam, TurnRequest, TurnResult } from '../../src/llm/llm.types';
import { testConfig } from './helpers';

const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 };

const answer = (text: string, stopReason = 'end_turn'): TurnResult => ({
  stopReason,
  content: [{ type: 'text', text }],
  toolUses: [],
  model: 'claude-opus-5-5',
  fellBack: false,
  usage,
});

const toolCall = (name: string, input: unknown, id = `tu_${name}`, stopReason = 'tool_use'): TurnResult => ({
  stopReason,
  content: [{ type: 'tool_use', id, name, input: input as Record<string, unknown> }],
  toolUses: [{ id, name, input }],
  model: 'claude-opus-5-5',
  fellBack: false,
  usage,
});

class ScriptedProvider implements LlmProvider {
  readonly name = 'scripted';
  readonly requests: TurnRequest[] = [];
  constructor(private readonly script: TurnResult[]) {}

  async runTurn(request: TurnRequest, callbacks: { onText(d: string): void }): Promise<TurnResult> {
    this.requests.push({ ...request, messages: [...request.messages] });
    const next = this.script.shift();
    if (!next) throw new Error('script exhausted');
    for (const b of next.content) if (b.type === 'text') callbacks.onText(b.text);
    return next;
  }
}

function setup(script: TurnResult[], opts: { saveOk?: boolean; maxToolRounds?: number } = {}) {
  const llm = new ScriptedProvider(script);
  const saved: MessageParam[][] = [];
  const conversations = {
    save: jest.fn(async (_id: string, messages: MessageParam[]) => {
      saved.push(messages);
      return opts.saveOk ?? true;
    }),
  } as unknown as ConversationRepository;
  const execute = jest.fn(async (name: string): Promise<ToolOutcome> => ({ content: `result of ${name}`, isError: false }));
  const tools = { definitions: [], execute } as unknown as SupportTools;
  const service = new ChatService(llm, testConfig({ maxToolRounds: opts.maxToolRounds ?? 3 }), tools, conversations);
  const events: ChatEvent[] = [];
  const conversation: StoredConversation = {
    id: 'conv-1',
    customerId: 'cust_1',
    messages: [{ role: 'user', content: 'earlier' }, { role: 'assistant', content: 'earlier answer' }],
    version: 4,
  };
  const run = (text = 'hello') => service.runTurn(conversation, text, (e) => events.push(e), new AbortController().signal);
  return { llm, saved, execute, events, run, conversations };
}

const types = (events: ChatEvent[]) => events.map((e) => e.type);

describe('ChatService.runTurn', () => {
  it('streams a plain answer and saves the history with the expected version', async () => {
    const t = setup([answer('Hi there')]);
    await t.run('hello');
    expect(types(t.events)).toEqual(['conversation', 'text', 'done']);
    expect(t.conversations.save).toHaveBeenCalledWith('conv-1', expect.any(Array), 4);
    expect(t.saved[0].slice(-2)).toEqual([
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hi there' }] },
    ]);
  });

  it('runs tools, feeds results back, then answers', async () => {
    const t = setup([toolCall('search_knowledge_base', { query: 'refund' }), answer('Refunds within 7 days [1].')]);
    await t.run('refund?');
    expect(t.execute).toHaveBeenCalledWith('search_knowledge_base', { query: 'refund' }, expect.objectContaining({ customerId: 'cust_1', conversationId: 'conv-1' }));
    expect(types(t.events)).toEqual(['conversation', 'tool_call', 'tool_result', 'text', 'done']);
    const second = t.llm.requests[1].messages;
    expect(second[second.length - 1]).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'tu_search_knowledge_base', content: 'result of search_knowledge_base', is_error: false }],
    });
    const done = t.events.find((e) => e.type === 'done');
    expect(done).toMatchObject({ usage: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 4 } });
  });

  it('lists only the sources the answer cites', async () => {
    const t = setup([toolCall('search_knowledge_base', { query: 'q' }), answer('See [2].')]);
    (t.execute as jest.Mock).mockImplementationOnce(async (_n: string, _i: unknown, ctx: { sources: { add(c: unknown): void } }) => {
      for (const id of ['a', 'b', 'c']) ctx.sources.add({ chunkId: id, title: id, heading: '', source: `help/${id}` });
      return { content: 'passages', isError: false };
    });
    await t.run();
    const sources = t.events.find((e) => e.type === 'sources');
    expect(sources).toEqual({ type: 'sources', sources: [{ n: 2, title: 'b', heading: '', source: 'help/b' }] });
  });

  it('continues after pause_turn without adding a user message', async () => {
    const t = setup([answer('part one ', 'pause_turn'), answer('part two')]);
    await t.run();
    const second = t.llm.requests[1].messages;
    expect(second[second.length - 1]).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'part one ' }] });
    expect(types(t.events)).toContain('done');
  });

  it('discards the turn on a refusal', async () => {
    const t = setup([answer('partial', 'refusal')]);
    await t.run();
    expect(t.events[t.events.length - 1]).toMatchObject({ type: 'error', code: 'refused' });
    expect(t.conversations.save).not.toHaveBeenCalled();
  });

  it('never runs a tool call that was cut off by max_tokens', async () => {
    const t = setup([toolCall('create_support_ticket', { subject: 'x' }, 'tu1', 'max_tokens')]);
    await t.run();
    expect(t.execute).not.toHaveBeenCalled();
    expect(t.events[t.events.length - 1]).toMatchObject({ type: 'error', code: 'truncated' });
    expect(t.conversations.save).not.toHaveBeenCalled();
  });

  it('stops after the configured number of tool rounds', async () => {
    const t = setup(
      [toolCall('search_knowledge_base', {}, 'a'), toolCall('search_knowledge_base', {}, 'b'), toolCall('search_knowledge_base', {}, 'c')],
      { maxToolRounds: 2 },
    );
    await t.run();
    expect(t.execute).toHaveBeenCalledTimes(2);
    expect(t.events[t.events.length - 1]).toMatchObject({ type: 'error', code: 'too_many_tool_calls' });
    expect(t.conversations.save).not.toHaveBeenCalled();
  });

  it('reports a conflict when another turn saved first', async () => {
    const t = setup([answer('hi')], { saveOk: false });
    await t.run();
    expect(t.events[t.events.length - 1]).toMatchObject({ type: 'error', code: 'conflict' });
  });

  it('turns provider failures into an error event', async () => {
    const t = setup([]);
    await t.run();
    expect(t.events[t.events.length - 1]).toMatchObject({ type: 'error', code: 'upstream_error' });
  });
});
