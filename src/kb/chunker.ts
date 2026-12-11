export interface Chunk {
  heading: string;
  content: string;
}

export interface ChunkOptions {
  maxChars: number;
  overlapChars: number;
}

interface Section {
  heading: string;
  paragraphs: string[];
}

/** Split markdown into sections by heading, keeping the heading path ("Billing > Refunds"). */
function sections(markdown: string): Section[] {
  const out: Section[] = [];
  const path: string[] = [];
  let current: Section = { heading: '', paragraphs: [] };
  let buffer: string[] = [];

  const flushParagraph = (): void => {
    const text = buffer.join('\n').trim();
    if (text) current.paragraphs.push(text);
    buffer = [];
  };

  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      if (current.paragraphs.length) out.push(current);
      const level = heading[1].length;
      path.length = level - 1;
      path[level - 1] = heading[2].trim();
      current = { heading: path.filter(Boolean).join(' > '), paragraphs: [] };
    } else if (line.trim() === '') {
      flushParagraph();
    } else {
      buffer.push(line);
    }
  }
  flushParagraph();
  if (current.paragraphs.length) out.push(current);
  return out;
}

/** Break text that is longer than max at sentence ends, or hard-cut if a sentence is too long. */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) ?? [text];
  const parts: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if ((current + sentence).length > max && current) {
      parts.push(current.trim());
      current = '';
    }
    if (sentence.length > max) {
      for (let i = 0; i < sentence.length; i += max) parts.push(sentence.slice(i, i + max).trim());
    } else {
      current += sentence;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}

/** The tail of text, starting at a word boundary, at most n characters long. */
function tail(text: string, n: number): string {
  if (n <= 0 || text.length <= n) return n <= 0 ? '' : text;
  const slice = text.slice(text.length - n);
  const space = slice.indexOf(' ');
  return space === -1 ? slice : slice.slice(space + 1);
}

/**
 * Markdown-aware chunker. Paragraphs are packed into chunks of at most maxChars
 * within a section; consecutive chunks of the same section share overlapChars
 * of context so an answer that straddles a boundary is still retrievable.
 */
export function chunkMarkdown(markdown: string, { maxChars, overlapChars }: ChunkOptions): Chunk[] {
  const chunks: Chunk[] = [];
  for (const section of sections(markdown)) {
    const pieces = section.paragraphs.flatMap((p) => splitLong(p, maxChars - overlapChars));
    let current = '';
    for (const piece of pieces) {
      const candidate = current ? `${current}\n\n${piece}` : piece;
      if (candidate.length > maxChars && current) {
        chunks.push({ heading: section.heading, content: current });
        const overlap = tail(current, overlapChars);
        current = overlap ? `${overlap}\n\n${piece}` : piece;
      } else {
        current = candidate;
      }
    }
    if (current) chunks.push({ heading: section.heading, content: current });
  }
  return chunks;
}
