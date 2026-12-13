import { Inject, Injectable, Logger } from '@nestjs/common';
import { ChunkRepository } from '../chunks/chunk.repository.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { EMBEDDINGS, type EmbeddingProvider } from '../embeddings/embeddings.js';
import { LLM, NOT_FOUND_ANSWER, type LlmProvider } from '../llm/llm.js';
import type { AskRequest } from './ask.dto.js';
import { attributeCitations } from './attribution.js';
import { buildMessages, retrievalQuery, toSources, type Source } from './prompt.js';

export type AskEvent =
  | { event: 'sources'; data: Source[] }
  | { event: 'token'; data: { text: string } }
  | {
      event: 'done';
      data: {
        provider: string;
        model: string;
        usage: { input_tokens: number; output_tokens: number };
        retrieval_ms: number;
        total_ms: number;
        /** Present when citations were added after the fact: replaces the streamed text. */
        final_answer?: string;
      };
    };

@Injectable()
export class AskService {
  private readonly logger = new Logger(AskService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMBEDDINGS) private readonly embeddings: EmbeddingProvider,
    @Inject(LLM) private readonly llm: LlmProvider,
    private readonly chunks: ChunkRepository,
  ) {}

  /** Retrieval only: used by /ask and by the evaluation script. */
  async retrieve(req: Pick<AskRequest, 'question' | 'documents' | 'history' | 'top_k'>): Promise<Source[]> {
    const query = retrievalQuery(req.question, req.history);
    const [embedding] = await this.embeddings.embed([query]);
    const found = await this.chunks.hybridSearch(
      req.documents.map((d) => d.id),
      embedding,
      query,
      req.top_k ?? this.config.retrievalTopK,
    );
    return toSources(found, new Map(req.documents.map((d) => [d.id, d.name])));
  }

  async *ask(req: AskRequest, signal?: AbortSignal): AsyncGenerator<AskEvent> {
    const started = Date.now();
    const sources = await this.retrieve(req);
    const retrievalMs = Date.now() - started;
    yield { event: 'sources', data: sources };

    let inputTokens = 0;
    let outputTokens = 0;
    let answer = '';

    if (sources.length === 0) {
      // Nothing relevant: answer honestly without paying for an LLM call.
      yield { event: 'token', data: { text: NOT_FOUND_ANSWER } };
    } else {
      const messages = buildMessages(req.question, sources, req.history);
      for await (const evt of this.llm.stream(messages, { maxTokens: this.config.llm.maxTokens, signal })) {
        if (evt.type === 'token') {
          answer += evt.text;
          yield { event: 'token', data: { text: evt.text } };
        }
        else {
          inputTokens = evt.inputTokens;
          outputTokens = evt.outputTokens;
        }
      }
    }

    // Models sometimes forget to cite; attach sources to their sentences.
    const finalAnswer = attributeCitations(answer, sources);
    const totalMs = Date.now() - started;
    this.logger.log(
      `Answered over ${req.documents.length} doc(s), ${sources.length} sources, ` +
        `${inputTokens}+${outputTokens} tokens, ${totalMs}ms`,
    );
    yield {
      event: 'done',
      data: {
        provider: this.llm.name,
        model: this.llm.model,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
        retrieval_ms: retrievalMs,
        total_ms: totalMs,
        ...(finalAnswer ? { final_answer: finalAnswer } : {}),
      },
    };
  }
}
