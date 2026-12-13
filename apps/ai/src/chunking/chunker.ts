import type { ExtractedPage } from '../extraction/extract.js';

export interface Chunk {
  index: number;
  page: number | null;
  content: string;
  tokenCount: number;
}

export interface ChunkOptions {
  maxTokens: number;
  overlapTokens: number;
}

/**
 * Rough token estimate (~4 characters per token for English).
 * Good enough for sizing chunks; providers report exact usage for billing.
 */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Splits text into sentence-ish units at sentence ends and line breaks. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Hard-splits a unit that is longer than the limit on its own (e.g. a table dump). */
function splitLong(unit: string, maxChars: number): string[] {
  if (unit.length <= maxChars) return [unit];
  const parts: string[] = [];
  let rest = unit;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < maxChars * 0.5) cut = maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Sliding window over sentences: each chunk holds up to `maxTokens`, and the
 * next chunk starts with the last ~`overlapTokens` of the previous one.
 *
 * Chunks never span two pages, so every citation points at exactly one page.
 */
export function chunkPages(pages: ExtractedPage[], options: ChunkOptions): Chunk[] {
  const maxChars = Math.max(200, options.maxTokens * 4);
  const overlapChars = Math.min(options.overlapTokens * 4, Math.floor(maxChars / 2));
  const chunks: Chunk[] = [];

  for (const { page, text } of pages) {
    const units = splitSentences(text).flatMap((s) => splitLong(s, maxChars));
    let start = 0;

    while (start < units.length) {
      let end = start;
      let length = 0;
      while (end < units.length && (end === start || length + units[end].length + 1 <= maxChars)) {
        length += units[end].length + 1;
        end++;
      }

      const content = units.slice(start, end).join(' ');
      chunks.push({ index: chunks.length, page, content, tokenCount: estimateTokens(content) });
      if (end >= units.length) break;

      // Step back for overlap, but always move forward by at least one unit.
      let next = end;
      let overlap = 0;
      while (next - 1 > start && overlap + units[next - 1].length + 1 <= overlapChars) {
        next--;
        overlap += units[next].length + 1;
      }
      start = next;
    }
  }

  return chunks;
}
