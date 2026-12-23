import { ANSWER_INSTRUCTION, buildMessages, retrievalQuery, SYSTEM_PROMPT, type Source } from '../ask/prompt.js';
import { loadConfig } from '../config/app-config.js';
import { createLlmProvider, LocalExtractiveChat, NOT_FOUND_ANSWER, type LlmEvent } from './llm.js';
import { readLines, readSseData } from './stream.js';

const source = (n: number, content: string, page: number | null = n): Source => ({
  n,
  chunk_id: n,
  document_id: 1,
  document_name: 'Handbook',
  page,
  content,
  score: 0.1,
});

async function collect(gen: AsyncGenerator<LlmEvent>) {
  let text = '';
  let usage: LlmEvent | undefined;
  for await (const e of gen) {
    if (e.type === 'token') text += e.text;
    else usage = e;
  }
  return { text, usage };
}

function streamOf(...parts: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
}

describe('prompt', () => {
  it('numbers sources with document name and page, and puts the question last', () => {
    const msgs = buildMessages('How much leave?', [source(1, 'You get 24 days.'), source(2, 'Notes.', null)], []);
    expect(msgs[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(msgs.at(-1)!.content).toBe(
      'SOURCES:\n[1] Handbook, page 1\nYou get 24 days.\n[2] Handbook\nNotes.\n\nQUESTION: How much leave?\n\n' +
        ANSWER_INSTRUCTION,
    );
  });

  it('keeps only the last 6 history messages', () => {
    const history = Array.from({ length: 10 }, (_, i) => ({ role: 'user' as const, content: `q${i}` }));
    expect(buildMessages('q', [], history)).toHaveLength(1 + 6 + 1);
  });

  it('expands short follow-up questions with the previous question for retrieval', () => {
    const history = [{ role: 'user', content: 'What is the meal allowance in India?' }];
    expect(retrievalQuery('and in Portugal?', history)).toBe('What is the meal allowance in India? and in Portugal?');
    expect(retrievalQuery('What is the policy on business class flights?', history)).toBe(
      'What is the policy on business class flights?',
    );
  });
});

describe('LocalExtractiveChat', () => {
  const llm = new LocalExtractiveChat();

  it('answers with the most relevant sentences and cites them', async () => {
    const msgs = buildMessages(
      'How many days of annual leave do employees get?',
      [
        source(1, 'The office is in Pune. Lunch is served at noon every day of the week.'),
        source(2, 'Every full-time employee receives 24 days of paid annual leave per calendar year.'),
      ],
      [],
    );
    const { text, usage } = await collect(llm.stream(msgs, { maxTokens: 100 }));
    expect(text).toContain('24 days of paid annual leave');
    expect(text).toContain('[2]');
    expect(text).not.toContain('Lunch');
    expect(usage).toMatchObject({ type: 'usage' });
  });

  it('says it could not find the answer when nothing matches', async () => {
    const msgs = buildMessages('What is the capital of Mars?', [source(1, 'Lunch is served at noon.')], []);
    expect((await collect(llm.stream(msgs, { maxTokens: 100 }))).text).toBe(NOT_FOUND_ANSWER);
  });
});

describe('createLlmProvider', () => {
  it('defaults to local and validates keys and models for hosted providers', () => {
    expect(createLlmProvider(loadConfig({})).name).toBe('local');
    expect(() => createLlmProvider(loadConfig({ LLM_PROVIDER: 'anthropic' }))).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => createLlmProvider(loadConfig({ LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'k' }))).toThrow(/LLM_MODEL/);
    expect(() => loadConfig({ LLM_PROVIDER: 'gpt' })).toThrow(/Invalid value/);
  });
});

describe('AnthropicChat', () => {
  it('sends no temperature and leaves room for thinking', async () => {
    const config = loadConfig({ LLM_PROVIDER: 'anthropic', LLM_MODEL: 'some-model', ANTHROPIC_API_KEY: 'k' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"24 days [1]."}}\n\n'),
    );
    const { text } = await collect(createLlmProvider(config).stream([{ role: 'user', content: 'q' }], config.llm));
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    fetchMock.mockRestore();
    expect(text).toBe('24 days [1].');
    expect(body).not.toHaveProperty('temperature');
    expect(body.max_tokens).toBe(16_000);
    expect(loadConfig({ LLM_PROVIDER: 'openai' }).llm.maxTokens).toBe(700);
  });
});

describe('stream helpers', () => {
  it('reassembles lines split across network chunks', async () => {
    const lines: string[] = [];
    for await (const l of readLines(streamOf('ab', 'c\r\nde', 'f\n', 'tail'))) lines.push(l);
    expect(lines).toEqual(['abc', 'def', 'tail']);
  });

  it('parses SSE data lines and skips [DONE]', async () => {
    const out: unknown[] = [];
    for await (const d of readSseData(streamOf('event: x\ndata: {"a":1}\n\n', 'data: [DONE]\n\n'))) out.push(d);
    expect(out).toEqual([{ a: 1 }]);
  });
});
