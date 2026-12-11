import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface GoldenCase {
  question: string;
  /** The help-center document that answers the question. */
  expectedSource: string;
  /** Facts a correct answer must state (used by the answer eval). */
  mustMention: string[];
}

export function loadGolden(): GoldenCase[] {
  return JSON.parse(readFileSync(join(__dirname, 'golden-set.json'), 'utf8')) as GoldenCase[];
}
