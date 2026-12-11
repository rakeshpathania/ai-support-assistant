const STOP_WORDS = new Set(
  'a an and are as at be by can do does for from how i if in is it its me my of on or our so that the their them then there this to was we what when where which who why will with you your'.split(
    ' ',
  ),
);

/** Very small suffix stripper. Good enough to fold plurals and -ing/-ed forms. */
export function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP_WORDS.has(t)).map(stem);
}
