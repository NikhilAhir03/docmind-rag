import { chunkPages, estimateTokens, splitSentences } from './chunker.js';

const sentence = (i: number) => `Sentence number ${i} talks about topic ${i} in some detail.`;

describe('chunker', () => {
  it('keeps short pages as a single chunk', () => {
    const chunks = chunkPages([{ page: 1, text: 'Hello world. Short page.' }], { maxTokens: 100, overlapTokens: 10 });
    expect(chunks).toEqual([{ index: 0, page: 1, content: 'Hello world. Short page.', tokenCount: 6 }]);
  });

  it('respects the size limit and overlaps consecutive chunks', () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(' ');
    const chunks = chunkPages([{ page: 3, text }], { maxTokens: 100, overlapTokens: 25 });

    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(400);
    for (let i = 1; i < chunks.length; i++) {
      const lastOfPrev = splitSentences(chunks[i - 1].content).at(-1)!;
      expect(chunks[i].content).toContain(lastOfPrev); // overlap
    }
    // Nothing is lost: every sentence appears somewhere.
    for (let i = 0; i < 60; i++) expect(chunks.some((c) => c.content.includes(sentence(i)))).toBe(true);
  });

  it('never merges text from different pages and numbers chunks globally', () => {
    const chunks = chunkPages(
      [
        { page: 1, text: 'Page one text.' },
        { page: 2, text: 'Page two text.' },
      ],
      { maxTokens: 500, overlapTokens: 50 },
    );
    expect(chunks.map((c) => [c.index, c.page, c.content])).toEqual([
      [0, 1, 'Page one text.'],
      [1, 2, 'Page two text.'],
    ]);
  });

  it('hard-splits a single enormous "sentence" instead of looping forever', () => {
    const chunks = chunkPages([{ page: null, text: 'word '.repeat(2000) }], { maxTokens: 100, overlapTokens: 20 });
    expect(chunks.length).toBeGreaterThan(10);
    expect(chunks.every((c) => c.content.length <= 400)).toBe(true);
  });

  it('estimates tokens at ~4 characters each', () => {
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('')).toBe(1);
  });
});
