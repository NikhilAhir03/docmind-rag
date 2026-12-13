import { createHash } from 'node:crypto';
import type { AppConfig } from '../config/app-config.js';

export const EMBEDDINGS = Symbol('EMBEDDINGS');

export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export class ProviderError extends Error {}

function l2normalize(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function checkDimensions(vectors: number[][], expected: number, provider: string): number[][] {
  for (const v of vectors) {
    if (v.length !== expected) {
      throw new ProviderError(
        `${provider} returned ${v.length}-dimensional vectors but EMBEDDING_DIMENSIONS=${expected}. ` +
          'Set EMBEDDING_DIMENSIONS to match the model and recreate the document_chunks table.',
      );
    }
  }
  return vectors;
}

const STOP_WORDS = new Set(
  'a an and are as at be by for from has have how i in is it its of on or our that the their this to was we what when where which who will with you your does do can need mean get much many should would could me my am there any tell'.split(
    ' ',
  ),
);

/** Lowercases, strips punctuation, drops stop words and applies light stemming. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => (t.length > 1 || /\d/.test(t)) && !STOP_WORDS.has(t))
    .map((t) => t.replace(/(ing|ed|es|s)$/u, '') || t);
}

/**
 * Offline embeddings using feature hashing of words and word pairs.
 * No semantic understanding (synonyms won't match), but deterministic, free and
 * fast: ideal for tests, CI and trying the app without API keys.
 */
export class LocalHashEmbeddings implements EmbeddingProvider {
  readonly name = 'local';

  constructor(
    readonly dimensions: number,
    readonly model = 'hashing-v1',
  ) {}

  embed(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((t) => this.embedOne(t)));
  }

  private embedOne(text: string): number[] {
    const v = new Array<number>(this.dimensions).fill(0);
    const tokens = tokenize(text);
    const features = [...tokens, ...tokens.slice(1).map((t, i) => `${tokens[i]}_${t}`)];
    for (const f of features) {
      const h = createHash('md5').update(f).digest();
      const idx = h.readUInt32LE(0) % this.dimensions;
      const sign = h[4] & 1 ? 1 : -1;
      v[idx] += sign * (f.includes('_') ? 0.5 : 1);
    }
    return l2normalize(v);
  }
}

export class OpenAIEmbeddings implements EmbeddingProvider {
  readonly name = 'openai';
  private static readonly BATCH = 96;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    readonly model: string,
    readonly dimensions: number,
  ) {
    if (!apiKey) throw new ProviderError('OPENAI_API_KEY is required for EMBEDDING_PROVIDER=openai');
  }

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += OpenAIEmbeddings.BATCH) {
      const res = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          input: texts.slice(i, i + OpenAIEmbeddings.BATCH),
          dimensions: this.dimensions,
        }),
      });
      if (!res.ok) throw new ProviderError(`OpenAI embeddings failed (${res.status}): ${await res.text()}`);
      const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
      out.push(...json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return checkDimensions(out, this.dimensions, 'OpenAI');
  }
}

export class OllamaEmbeddings implements EmbeddingProvider {
  readonly name = 'ollama';

  constructor(
    private readonly baseUrl: string,
    readonly model: string,
    readonly dimensions: number,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    const res = await fetch(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!res.ok) throw new ProviderError(`Ollama embeddings failed (${res.status}): ${await res.text()}`);
    const json = (await res.json()) as { embeddings: number[][] };
    return checkDimensions(json.embeddings.map(l2normalize), this.dimensions, 'Ollama');
  }
}

export function createEmbeddingProvider(config: AppConfig): EmbeddingProvider {
  const { provider, model, dimensions } = config.embeddings;
  switch (provider) {
    case 'openai':
      return new OpenAIEmbeddings(config.openai.apiKey, config.openai.baseUrl, model, dimensions);
    case 'ollama':
      return new OllamaEmbeddings(config.ollama.baseUrl, model, dimensions);
    default:
      return new LocalHashEmbeddings(dimensions, model);
  }
}

/** pgvector text format: [0.1,0.2,...] */
export function toPgVector(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(7) : '0')).join(',')}]`;
}
