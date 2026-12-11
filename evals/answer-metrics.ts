export interface AnswerChecks {
  searched: boolean;
  cited: boolean;
  mentions: boolean;
  missing: string[];
}

const normalize = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ');

/** Deterministic checks on one answer: did it search, cite a passage, and state the key facts? */
export function checkAnswer(answer: string, toolsCalled: string[], mustMention: string[]): AnswerChecks {
  const text = normalize(answer);
  const missing = mustMention.filter((m) => !text.includes(normalize(m)));
  return {
    searched: toolsCalled.includes('search_knowledge_base'),
    cited: /\[\d+\]/.test(answer),
    mentions: missing.length === 0,
    missing,
  };
}
