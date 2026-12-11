import { chunkMarkdown } from '../../src/kb/chunker';

describe('chunkMarkdown', () => {
  it('keeps the heading path with each chunk', () => {
    const md = '# Billing\n\nIntro text.\n\n## Refunds\n\nRefunds take 5 days.\n\n### Annual\n\nPro rata within 30 days.';
    const chunks = chunkMarkdown(md, { maxChars: 800, overlapChars: 50 });
    expect(chunks.map((c) => c.heading)).toEqual(['Billing', 'Billing > Refunds', 'Billing > Refunds > Annual']);
    expect(chunks[1].content).toBe('Refunds take 5 days.');
  });

  it('resets deeper headings when a shallower one appears', () => {
    const md = '# A\n\n## B\n\ntext b\n\n# C\n\ntext c';
    expect(chunkMarkdown(md, { maxChars: 800, overlapChars: 0 }).map((c) => c.heading)).toEqual(['A > B', 'C']);
  });

  it('packs paragraphs up to maxChars and overlaps consecutive chunks', () => {
    const paragraph = (n: number) => `Paragraph ${n} ` + 'word '.repeat(30);
    const md = `# Doc\n\n${[1, 2, 3, 4, 5, 6].map(paragraph).join('\n\n')}`;
    const chunks = chunkMarkdown(md, { maxChars: 400, overlapChars: 60 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(400 + 60);
    // The start of each later chunk repeats the end of the one before it.
    const tailOfFirst = chunks[0].content.slice(-20).trim();
    expect(chunks[1].content).toContain(tailOfFirst);
  });

  it('splits one very long paragraph at sentence ends', () => {
    const sentence = 'This sentence is about forty characters. ';
    const md = `# Long\n\n${sentence.repeat(60)}`;
    const chunks = chunkMarkdown(md, { maxChars: 300, overlapChars: 40 });
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((c) => c.content.length <= 340)).toBe(true);
  });

  it('ignores empty sections', () => {
    expect(chunkMarkdown('# Empty\n\n## Also empty\n', { maxChars: 500, overlapChars: 0 })).toEqual([]);
  });
});
