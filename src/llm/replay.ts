import type Anthropic from '@anthropic-ai/sdk';
import type { ContentBlockParam } from './llm.types';

/** Block types that are safe to echo back before a fallback boundary. */
const KEEP_BEFORE_FALLBACK = new Set(['text', 'fallback']);

/**
 * Turn a response's content into params to append to the history.
 *
 * Everything is echoed unchanged (thinking blocks included, so later turns keep
 * their reasoning), with one exception from the server-side fallback rules: when
 * a request fell back to another model mid-output, thinking, redacted_thinking,
 * tool_use and any other model-internal blocks that appear before the last
 * `fallback` block are dropped. The `fallback` block itself stays where it was.
 */
export function contentForReplay(content: Anthropic.Beta.BetaContentBlock[]): ContentBlockParam[] {
  let boundary = -1;
  content.forEach((block, i) => {
    if (block.type === 'fallback') boundary = i;
  });

  const out: ContentBlockParam[] = [];
  content.forEach((block, i) => {
    if (i < boundary && !KEEP_BEFORE_FALLBACK.has(block.type)) return;
    if (block.type === 'fallback') {
      out.push({ type: 'fallback', from: { model: block.from.model }, to: { model: block.to.model } });
      return;
    }
    out.push(block as unknown as ContentBlockParam);
  });
  return out;
}
