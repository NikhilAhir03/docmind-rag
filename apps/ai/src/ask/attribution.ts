import { tokenize } from '../embeddings/embeddings.js';
import { NOT_FOUND_ANSWER } from '../llm/llm.js';
import type { Source } from './prompt.js';

/** Share of a sentence's words that must appear in a source to cite it. */
export const MIN_OVERLAP = 0.5;

/**
 * Safety net for models that forget to cite: when an answer contains no [n]
 * markers, attach to each sentence the source passage it overlaps most with
 * (if the overlap is strong enough). Returns null when nothing should change.
 */
export function attributeCitations(answer: string, sources: Source[]): string | null {
  const text = answer.trim();
  if (!text || sources.length === 0 || /\[\d+\]/.test(text) || text.includes(NOT_FOUND_ANSWER)) return null;

  const sourceTerms = sources.map((s) => new Set(tokenize(s.content)));
  const sentences = answer.match(/[^.!?\n]+(?:[.!?]+|$)\s*|\n+/g) ?? [answer];
  let changed = false;

  const out = sentences.map((sentence) => {
    const terms = [...new Set(tokenize(sentence))];
    if (terms.length < 2) return sentence;

    let best = -1;
    let bestScore = 0;
    sourceTerms.forEach((set, i) => {
      const score = terms.filter((t) => set.has(t)).length / terms.length;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0 || bestScore < MIN_OVERLAP) return sentence;

    changed = true;
    const [, body, punct, space] = /^([\s\S]*?)([.!?]*)(\s*)$/.exec(sentence)!;
    return `${body} [${sources[best].n}]${punct}${space}`;
  });

  return changed ? out.join('') : null;
}
