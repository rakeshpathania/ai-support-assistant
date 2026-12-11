/**
 * Answer-quality eval: runs every golden question through the real chat loop
 * (search tool, Claude, citations) and checks the answers.
 *
 *  - searched: the model looked the answer up instead of guessing
 *  - cited:    the answer cites a passage as [n]
 *  - mentions: the answer states the facts listed in golden-set.json
 *  - grounded: optional (EVAL_JUDGE=1) a second Claude call checks that every
 *              claim in the answer is supported by the retrieved passages
 *
 * Calls the Claude API, so it costs money and is not run in CI:
 *   LLM_PROVIDER=anthropic ANTHROPIC_API_KEY=... npm run eval:answers
 */
import 'reflect-metadata';
import Anthropic from '@anthropic-ai/sdk';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { ChatEvent } from '../src/chat/chat.events';
import { ChatService } from '../src/chat/chat.service';
import { loadConfig } from '../src/config/config';
import { KbService } from '../src/kb/kb.service';
import { checkAnswer } from './answer-metrics';
import { loadGolden } from './golden';

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    grounded: { type: 'boolean' },
    unsupported_claims: { type: 'array', items: { type: 'string' } },
  },
  required: ['grounded', 'unsupported_claims'],
  additionalProperties: false,
} as const;

async function judge(client: Anthropic, question: string, passages: string, answer: string): Promise<boolean> {
  const response = await client.messages.create({
    model: process.env.JUDGE_MODEL ?? 'claude-opus-5-5',
    max_tokens: 2048,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: JUDGE_SCHEMA } },
    messages: [
      {
        role: 'user',
        content:
          'You grade a support assistant. Decide whether every factual claim in the answer is supported by the ' +
          'help-center passages. Greetings, offers to help and citations do not count as claims.\n\n' +
          `<question>${question}</question>\n<passages>${passages}</passages>\n<answer>${answer}</answer>`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') return false;
  const text = response.content.find((b) => b.type === 'text');
  return text ? (JSON.parse(text.text) as { grounded: boolean }).grounded : false;
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.llm.provider !== 'anthropic') {
    console.log('Note: LLM_PROVIDER is not "anthropic"; scores reflect the offline mock, not a model.\n');
  }
  const useJudge = process.env.EVAL_JUDGE === '1';
  const client = useJudge ? new Anthropic() : null;

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const chat = app.get(ChatService);
    const kb = app.get(KbService);
    const golden = loadGolden();
    const totals = { searched: 0, cited: 0, mentions: 0, grounded: 0, errors: 0 };

    for (const c of golden) {
      const conversation = await chat.open('eval-runner');
      let answer = '';
      const tools: string[] = [];
      let error: string | null = null;
      await chat.runTurn(
        conversation,
        c.question,
        (e: ChatEvent) => {
          if (e.type === 'text') answer += e.delta;
          if (e.type === 'tool_call') tools.push(e.name);
          if (e.type === 'error') error = e.code;
        },
        new AbortController().signal,
      );
      if (error) {
        totals.errors++;
        console.log(`ERROR ${error}  ${c.question}`);
        continue;
      }
      const checks = checkAnswer(answer, tools, c.mustMention);
      let grounded: boolean | null = null;
      if (client) {
        const passages = (await kb.search(c.question)).map((p) => p.content).join('\n---\n');
        grounded = await judge(client, c.question, passages, answer);
      }
      totals.searched += Number(checks.searched);
      totals.cited += Number(checks.cited);
      totals.mentions += Number(checks.mentions);
      totals.grounded += Number(grounded === true);
      const flags = [checks.searched ? '' : 'no-search', checks.cited ? '' : 'no-citation', checks.mentions ? '' : `missing ${checks.missing.join(', ')}`, grounded === false ? 'ungrounded' : '']
        .filter(Boolean)
        .join('; ');
      console.log(`${flags ? 'FAIL' : 'ok  '}  ${c.question}${flags ? `  (${flags})` : ''}`);
    }

    const n = golden.length;
    const pct = (x: number) => `${((x / n) * 100).toFixed(0)}%`;
    console.log(
      `\nsearched ${pct(totals.searched)}  cited ${pct(totals.cited)}  key facts ${pct(totals.mentions)}` +
        `${client ? `  grounded ${pct(totals.grounded)}` : ''}  errors ${totals.errors}`,
    );
  } finally {
    await app.close();
  }
}

void main();
