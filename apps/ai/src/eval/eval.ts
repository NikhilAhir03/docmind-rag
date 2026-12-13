/**
 * Retrieval + answer evaluation.
 *
 *   npm run eval                       # local providers (no API keys)
 *   EMBEDDING_PROVIDER=openai LLM_PROVIDER=openai LLM_MODEL=... npm run eval -- --out ../../eval/results/openai.json
 *
 * Ingests the sample corpus into pgvector, asks every question in
 * eval/questions.json across ALL documents, and measures:
 *   - hit@1 / hit@5: is a passage with the evidence (right document and page) ranked 1st / in the top 5?
 *   - MRR: mean reciprocal rank of the first correct passage
 *   - answer accuracy: does the answer contain every expected keyword?
 *   - citation accuracy: does the answer cite at least one correct passage?
 *   - abstention: for unanswerable questions, does it say it couldn't find the answer?
 */
import { NestFactory } from '@nestjs/core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Source } from '../ask/prompt.js';

const ROOT = resolve(import.meta.dirname, '../../../..');
const EVAL_DIR = resolve(ROOT, 'eval');
const FIRST_DOC_ID = 990_001;

interface Question {
  id: string;
  question: string;
  document: string | null;
  page: number | null;
  evidence: string | null;
  answer_keywords: string[];
}

interface Spec {
  documents: { file: string; mime_type: string; name: string }[];
  questions: Question[];
}

const outArg = process.argv.indexOf('--out');
const outPath = resolve(process.cwd(), outArg > 0 ? process.argv[outArg + 1] : '../../eval/results/latest.json');

// Point the service at the local corpus and the test database before the app boots.
process.env.STORAGE_DRIVER = 'local';
process.env.LOCAL_STORAGE_ROOT = resolve(EVAL_DIR, 'corpus');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
process.env.AI_SERVICE_SECRET ??= 'eval';
// The sample documents are short; smaller chunks make retrieval a real test
// (at the default 800 tokens, each document would be a single chunk).
process.env.CHUNK_MAX_TOKENS ??= '100';
process.env.CHUNK_OVERLAP_TOKENS ??= '20';

const matches = (s: Source, q: Question) =>
  s.document_name === q.document &&
  (q.page === null || s.page === q.page) &&
  s.content.toLowerCase().includes((q.evidence ?? '').toLowerCase());

const pct = (n: number, d: number) => (d === 0 ? '–' : `${((100 * n) / d).toFixed(0)}%`);

async function main() {
  const { AppModule } = await import('../app.module.js');
  const { IngestPipeline } = await import('../ingest/ingest.pipeline.js');
  const { AskService } = await import('../ask/ask.service.js');
  const { ChunkRepository } = await import('../chunks/chunk.repository.js');
  const { APP_CONFIG } = await import('../config/app-config.js');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const config = app.get(APP_CONFIG);
  const pipeline = app.get(IngestPipeline);
  const asks = app.get(AskService);
  const chunks = app.get(ChunkRepository);

  const spec = JSON.parse(readFileSync(resolve(EVAL_DIR, 'questions.json'), 'utf8')) as Spec;
  const docs = spec.documents.map((d, i) => ({ ...d, id: FIRST_DOC_ID + i }));

  console.log(`Embeddings: ${config.embeddings.provider}/${config.embeddings.model}  LLM: ${config.llm.provider}/${config.llm.model}`);
  let chunkCount = 0;
  for (const d of docs) {
    const r = await pipeline.run({ document_id: d.id, storage_path: d.file, mime_type: d.mime_type as never });
    chunkCount += r.chunks;
    console.log(`  ingested ${d.name}: ${r.pages} page(s), ${r.chunks} chunks`);
  }

  const all = docs.map((d) => ({ id: d.id, name: d.name }));
  const rows: Record<string, unknown>[] = [];
  let totalMs = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  for (const q of spec.questions) {
    let sources: Source[] = [];
    let answer = '';
    const started = Date.now();
    for await (const evt of asks.ask({ question: q.question, documents: all, history: [], top_k: 5 })) {
      if (evt.event === 'sources') sources = evt.data;
      else if (evt.event === 'token') answer += evt.data.text;
      else {
        if (evt.data.final_answer) answer = evt.data.final_answer;
        inputTokens += evt.data.usage.input_tokens;
        outputTokens += evt.data.usage.output_tokens;
      }
    }
    totalMs += Date.now() - started;

    const answerable = q.document !== null;
    const rank = answerable ? sources.findIndex((s) => matches(s, q)) + 1 : 0;
    const cited = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    // The exact phrase, or a clear equivalent ("not specified in the sources").
    const abstained =
      /couldn.?t find|could not find|cannot find|can.?t find/i.test(answer) ||
      /\bnot (?:specified|mentioned|provided|stated|found|included|available)\b.{0,40}\b(?:sources?|documents?|text)\b/i.test(answer);

    rows.push({
      id: q.id,
      answerable,
      rank,
      hit1: rank === 1,
      hit5: rank >= 1 && rank <= 5,
      answer_correct: answerable
        ? q.answer_keywords.every((k) => answer.toLowerCase().includes(k.toLowerCase()))
        : abstained,
      citation_correct: answerable ? cited.some((n) => sources[n - 1] && matches(sources[n - 1], q)) : null,
      answer,
    });
  }

  for (const d of docs) await chunks.deleteForDocument(d.id);
  await app.close();

  const answerable = rows.filter((r) => r.answerable);
  const unanswerable = rows.filter((r) => !r.answerable);
  const count = (list: typeof rows, key: string) => list.filter((r) => r[key] === true).length;
  const mrr = answerable.reduce((s, r) => s + ((r.rank as number) > 0 ? 1 / (r.rank as number) : 0), 0) / answerable.length;

  const summary = {
    embeddings: `${config.embeddings.provider}/${config.embeddings.model}`,
    llm: `${config.llm.provider}/${config.llm.model}`,
    documents: docs.length,
    chunks: chunkCount,
    questions: rows.length,
    hit_at_1: count(answerable, 'hit1') / answerable.length,
    hit_at_5: count(answerable, 'hit5') / answerable.length,
    mrr: Number(mrr.toFixed(3)),
    answer_accuracy: count(answerable, 'answer_correct') / answerable.length,
    citation_accuracy: count(answerable, 'citation_correct') / answerable.length,
    abstention_accuracy: unanswerable.length ? count(unanswerable, 'answer_correct') / unanswerable.length : null,
    avg_latency_ms: Math.round(totalMs / rows.length),
    tokens: { input: inputTokens, output: outputTokens },
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ summary, results: rows }, null, 2) + '\n');

  console.log(`
| Metric | Result |
|---|---|
| Retrieval hit@1 | ${pct(count(answerable, 'hit1'), answerable.length)} |
| Retrieval hit@5 | ${pct(count(answerable, 'hit5'), answerable.length)} |
| MRR | ${summary.mrr} |
| Answer accuracy | ${pct(count(answerable, 'answer_correct'), answerable.length)} |
| Citation accuracy | ${pct(count(answerable, 'citation_correct'), answerable.length)} |
| Says "not found" when it should | ${pct(count(unanswerable, 'answer_correct'), unanswerable.length)} |
| Avg. time per question | ${summary.avg_latency_ms} ms |

${answerable.length} answerable + ${unanswerable.length} unanswerable questions over ${docs.length} documents (${chunkCount} chunks).
Results written to ${outPath}`);

  const missed = rows.filter((r) => r.answer_correct !== true).map((r) => r.id);
  if (missed.length) console.log(`Incorrect: ${missed.join(', ')}`);

  // Optional quality gates for CI: --min-hit5 0.9 --min-answer 0.75 --min-cited 0.5
  const gate = (flag: string, value: number, label: string) => {
    const i = process.argv.indexOf(flag);
    if (i < 0) return;
    const min = Number(process.argv[i + 1]);
    if (value < min) {
      console.error(`FAIL: ${label} ${(value * 100).toFixed(0)}% is below the required ${(min * 100).toFixed(0)}%`);
      process.exitCode = 1;
    }
  };
  gate('--min-hit5', summary.hit_at_5, 'hit@5');
  gate('--min-answer', summary.answer_accuracy, 'answer accuracy');
  gate(
    '--min-cited',
    answerable.filter((r) => /\[\d+\]/.test(String(r.answer))).length / answerable.length,
    'share of answers with a citation',
  );

  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Eval: ${summary.embeddings} + ${summary.llm}\n\n| hit@1 | hit@5 | MRR | answers | citations | abstains | avg ms |\n|---|---|---|---|---|---|---|\n` +
        `| ${pct(count(answerable, 'hit1'), answerable.length)} | ${pct(count(answerable, 'hit5'), answerable.length)} | ${summary.mrr} ` +
        `| ${pct(count(answerable, 'answer_correct'), answerable.length)} | ${pct(count(answerable, 'citation_correct'), answerable.length)} ` +
        `| ${pct(count(unanswerable, 'answer_correct'), unanswerable.length)} | ${summary.avg_latency_ms} |\n\n` +
        `<details><summary>Sample answers</summary>\n\n${rows
          .slice(0, 4)
          .concat(rows.filter((r) => !r.answerable).slice(0, 1))
          .map((r) => `- **${r.id}**: ${String(r.answer).replace(/\n/g, ' ').slice(0, 300)}`)
          .join('\n')}\n\n</details>\n\n`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
