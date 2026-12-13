import { BadRequestException } from '@nestjs/common';

export interface AskRequest {
  question: string;
  documents: { id: number; name: string }[];
  history: { role: 'user' | 'assistant'; content: string }[];
  top_k?: number;
}

export function parseAskRequest(body: unknown): AskRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof b.question !== 'string' || !b.question.trim()) errors.push('question is required');
  else if (b.question.length > 2000) errors.push('question must be at most 2000 characters');

  const docs = b.documents;
  if (
    !Array.isArray(docs) ||
    docs.length === 0 ||
    docs.length > 50 ||
    !docs.every((d) => Number.isInteger(d?.id) && typeof d?.name === 'string')
  ) {
    errors.push('documents must be a non-empty array (max 50) of {id, name}');
  }

  const history = b.history ?? [];
  if (
    !Array.isArray(history) ||
    !history.every((h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h?.content === 'string')
  ) {
    errors.push('history must be an array of {role: user|assistant, content}');
  }

  if (b.top_k !== undefined && (!Number.isInteger(b.top_k) || (b.top_k as number) < 1 || (b.top_k as number) > 20)) {
    errors.push('top_k must be an integer between 1 and 20');
  }

  if (errors.length) throw new BadRequestException(errors);
  return {
    question: (b.question as string).trim(),
    documents: docs as AskRequest['documents'],
    history: history as AskRequest['history'],
    top_k: b.top_k as number | undefined,
  };
}
