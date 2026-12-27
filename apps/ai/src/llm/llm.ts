import type { AppConfig } from '../config/app-config.js';
import { tokenize } from '../embeddings/embeddings.js';
import { ProviderError } from '../embeddings/embeddings.js';
import { readLines, readSseData } from './stream.js';

export const LLM = Symbol('LLM');

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmEvent =
  | { type: 'token'; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number };

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  stream(messages: ChatMessage[], opts: { maxTokens: number; signal?: AbortSignal }): AsyncGenerator<LlmEvent>;
}

async function ensureOk(res: Response, provider: string): Promise<ReadableStream<Uint8Array>> {
  if (!res.ok || !res.body) {
    throw new ProviderError(`${provider} request failed (${res.status}): ${await res.text().catch(() => '')}`);
  }
  return res.body;
}

export class OpenAIChat implements LlmProvider {
  readonly name = 'openai';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    readonly model: string,
  ) {
    if (!apiKey) throw new ProviderError('OPENAI_API_KEY is required for LLM_PROVIDER=openai');
    if (!model) throw new ProviderError('Set LLM_MODEL to an OpenAI chat model');
  }

  async *stream(messages: ChatMessage[], opts: { maxTokens: number; signal?: AbortSignal }) {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: opts.signal,
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        max_completion_tokens: opts.maxTokens,
        temperature: 0.1,
      }),
    });
    for await (const raw of readSseData(await ensureOk(res, 'OpenAI'))) {
      const evt = raw as {
        choices?: { delta?: { content?: string } }[];
        usage?: { prompt_tokens: number; completion_tokens: number } | null;
      };
      const text = evt.choices?.[0]?.delta?.content;
      if (text) yield { type: 'token', text } as const;
      if (evt.usage) {
        yield {
          type: 'usage',
          inputTokens: evt.usage.prompt_tokens,
          outputTokens: evt.usage.completion_tokens,
        } as const;
      }
    }
  }
}

export class AnthropicChat implements LlmProvider {
  readonly name = 'anthropic';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    readonly model: string,
  ) {
    if (!apiKey) throw new ProviderError('ANTHROPIC_API_KEY is required for LLM_PROVIDER=anthropic');
    if (!model) throw new ProviderError('Set LLM_MODEL to an Anthropic model');
  }

  async *stream(messages: ChatMessage[], opts: { maxTokens: number; signal?: AbortSignal }) {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const res = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      signal: opts.signal,
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        system,
        messages: messages.filter((m) => m.role !== 'system'),
        // No temperature: current Anthropic models reject sampling parameters with a 400.
        max_tokens: opts.maxTokens,
        stream: true,
      }),
    });

    let inputTokens = 0;
    let outputTokens = 0;
    for await (const raw of readSseData(await ensureOk(res, 'Anthropic'))) {
      const evt = raw as {
        type: string;
        delta?: { type?: string; text?: string };
        message?: { usage?: { input_tokens: number; output_tokens: number } };
        usage?: { output_tokens: number };
        error?: { message: string };
      };
      if (evt.type === 'message_start') {
        inputTokens = evt.message?.usage?.input_tokens ?? 0;
        outputTokens = evt.message?.usage?.output_tokens ?? 0;
      } else if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) {
        yield { type: 'token', text: evt.delta.text } as const;
      } else if (evt.type === 'message_delta' && evt.usage) {
        outputTokens = evt.usage.output_tokens;
      } else if (evt.type === 'error') {
        throw new ProviderError(`Anthropic stream error: ${evt.error?.message}`);
      }
    }
    yield { type: 'usage', inputTokens, outputTokens } as const;
  }
}

export class OllamaChat implements LlmProvider {
  readonly name = 'ollama';

  constructor(
    private readonly baseUrl: string,
    readonly model: string,
  ) {
    if (!model) throw new ProviderError('Set LLM_MODEL to an Ollama model you have pulled');
  }

  async *stream(messages: ChatMessage[], opts: { maxTokens: number; signal?: AbortSignal }) {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      signal: opts.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages,
        stream: true,
        options: { num_predict: opts.maxTokens, temperature: 0.1 },
      }),
    });
    for await (const line of readLines(await ensureOk(res, 'Ollama'))) {
      if (!line.trim()) continue;
      const evt = JSON.parse(line) as {
        message?: { content?: string };
        done?: boolean;
        prompt_eval_count?: number;
        eval_count?: number;
      };
      if (evt.message?.content) yield { type: 'token', text: evt.message.content } as const;
      if (evt.done) {
        yield {
          type: 'usage',
          inputTokens: evt.prompt_eval_count ?? 0,
          outputTokens: evt.eval_count ?? 0,
        } as const;
      }
    }
  }
}

export const NOT_FOUND_ANSWER = "I couldn't find that in your documents.";

/**
 * No-LLM fallback: answers by quoting the most relevant sentences from the
 * sources, with citations. Lets the whole app run with zero API keys, and is a
 * useful baseline in the evaluation.
 */
export class LocalExtractiveChat implements LlmProvider {
  readonly name = 'local';
  readonly model = 'extractive-v1';
  static readonly MIN_COVERAGE = 0.25;
  static readonly MAX_MISSING_SHARE = 1 / 3;

  async *stream(messages: ChatMessage[], _opts: { maxTokens: number; signal?: AbortSignal }) {
    const user = messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
    const question = /QUESTION:\s*([\s\S]*?)(?:\n\nAnswer the question in full sentences|$)/.exec(user)?.[1]?.trim() ?? user;
    const sources = [...user.matchAll(/\[(\d+)\][^\n]*\n([\s\S]*?)(?=\n\[\d+\][^\n]*\n|\n\nQUESTION:|$)/g)].map(
      (m) => ({ n: Number(m[1]), text: m[2].trim() }),
    );

    // Overlapping chunks repeat sentences: keep the first (highest-ranked) copy.
    const seen = new Set<string>();
    const sentences = sources.flatMap((s) =>
      s.text
        .split(/(?<=[.!?])\s+/)
        .map((sentence) => ({ n: s.n, sentence: sentence.trim(), terms: new Set(tokenize(sentence)) }))
        .filter((x) => x.sentence.length > 20 && !seen.has(x.sentence) && seen.add(x.sentence)),
    );

    // Rare words carry the meaning of a question ("CEO", "E-317"), so weight by IDF.
    const qTerms = [...new Set(tokenize(question))];
    const idf = new Map(
      qTerms.map((t) => {
        const df = sentences.filter((s) => s.terms.has(t)).length;
        return [t, Math.log((sentences.length + 1) / (df + 0.5))];
      }),
    );
    const totalWeight = qTerms.reduce((s, t) => s + idf.get(t)!, 0) || 1;

    const scored = sentences
      .map((s) => {
        const covered = qTerms.filter((t) => s.terms.has(t)).reduce((sum, t) => sum + idf.get(t)!, 0);
        return { ...s, coverage: covered / totalWeight, score: covered / Math.sqrt(s.terms.size + 1) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    // Abstain when a large part of the question ("CEO", "deliver food") appears
    // nowhere in the sources, or when no sentence covers enough of the question.
    const vocabulary = new Set(sentences.flatMap((s) => [...s.terms]));
    const present = (t: string) =>
      vocabulary.has(t) || [...vocabulary].some((v) => v.length >= 4 && t.length >= 4 && (v.startsWith(t) || t.startsWith(v)));
    const missingShare = qTerms.length ? qTerms.filter((t) => !present(t)).length / qTerms.length : 1;
    const confident =
      missingShare < LocalExtractiveChat.MAX_MISSING_SHARE &&
      (scored[0]?.coverage ?? 0) >= LocalExtractiveChat.MIN_COVERAGE;
    const best = confident ? scored.filter((x) => x.score >= scored[0].score * 0.6).slice(0, 2) : [];
    const answer =
      best.length === 0
        ? NOT_FOUND_ANSWER
        : best.map((b) => `${b.sentence.replace(/[.!?]?$/, '.')} [${b.n}]`).join(' ');

    // Stream word by word so the UI behaves the same as with a real model.
    for (const word of answer.split(/(?<= )/)) yield { type: 'token', text: word } as const;
    yield {
      type: 'usage',
      inputTokens: Math.ceil(user.length / 4),
      outputTokens: Math.ceil(answer.length / 4),
    } as const;
  }
}

export function createLlmProvider(config: AppConfig): LlmProvider {
  const { provider, model } = config.llm;
  switch (provider) {
    case 'openai':
      return new OpenAIChat(config.openai.apiKey, config.openai.baseUrl, model);
    case 'anthropic':
      return new AnthropicChat(config.anthropic.apiKey, config.anthropic.baseUrl, model);
    case 'ollama':
      return new OllamaChat(config.ollama.baseUrl, model);
    default:
      return new LocalExtractiveChat();
  }
}
