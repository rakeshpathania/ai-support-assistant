import type Anthropic from '@anthropic-ai/sdk';
import { contentForReplay } from '../../src/llm/replay';

type Block = Anthropic.Beta.BetaContentBlock;
const text = (t: string) => ({ type: 'text', text: t, citations: null }) as unknown as Block;
const thinking = (t: string) => ({ type: 'thinking', thinking: t, signature: 'sig' }) as unknown as Block;
const toolUse = (id: string) => ({ type: 'tool_use', id, name: 'x', input: {} }) as unknown as Block;
const fallback = () =>
  ({ type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal' } }) as unknown as Block;

describe('contentForReplay', () => {
  it('echoes everything unchanged when there was no fallback', () => {
    const content = [thinking('t'), text('hi'), toolUse('a')];
    expect(contentForReplay(content)).toEqual(content);
  });

  it('drops model-internal blocks before the last fallback boundary and keeps the boundary in place', () => {
    const out = contentForReplay([thinking('t1'), text('partial'), toolUse('old'), fallback(), thinking('t2'), text('final'), toolUse('new')]);
    expect(out.map((b) => b.type)).toEqual(['text', 'fallback', 'thinking', 'text', 'tool_use']);
    expect(out[1]).toEqual({ type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } });
    expect((out[4] as { id: string }).id).toBe('new');
  });
});
