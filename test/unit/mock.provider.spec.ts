import { MockLlmProvider } from '../../src/llm/mock.provider';

describe('MockLlmProvider', () => {
  const llm = new MockLlmProvider();
  const noop = { onText: () => undefined };

  it('routes order numbers, ticket requests and questions to the right tool', async () => {
    const run = (text: string) => llm.runTurn({ system: '', tools: [], messages: [{ role: 'user', content: text }] }, noop);
    expect((await run('where is ord-10042?')).toolUses[0]).toMatchObject({ name: 'get_order_status', input: { orderId: 'ORD-10042' } });
    expect((await run('please open a ticket')).toolUses[0].name).toBe('create_support_ticket');
    expect((await run('how do refunds work')).toolUses[0]).toMatchObject({ name: 'search_knowledge_base', input: { query: 'how do refunds work' } });
  });

  it('answers from the first search passage with a citation', async () => {
    const deltas: string[] = [];
    const result = await llm.runTurn(
      {
        system: '',
        tools: [],
        messages: [
          { role: 'user', content: 'refunds?' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'search_knowledge_base', input: {} }] },
          {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 't1', content: '[1] Billing > Refunds\nFull refund within 7 days. Then credit.\n\n[2] Other\nx' }],
          },
        ],
      },
      { onText: (d) => deltas.push(d) },
    );
    expect(result.stopReason).toBe('end_turn');
    expect(deltas.join('')).toBe('Full refund within 7 days. [1]');
  });
});
