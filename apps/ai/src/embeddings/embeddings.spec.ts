import { createEmbeddingProvider, LocalHashEmbeddings, toPgVector, tokenize } from './embeddings.js';
import { loadConfig } from '../config/app-config.js';

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

describe('LocalHashEmbeddings', () => {
  const provider = new LocalHashEmbeddings(256);

  it('produces normalized vectors of the configured size', async () => {
    const [v] = await provider.embed(['annual leave policy']);
    expect(v).toHaveLength(256);
    expect(cosine(v, v)).toBeCloseTo(1, 5);
  });

  it('is deterministic', async () => {
    const [a] = await provider.embed(['same text']);
    const [b] = await provider.embed(['same text']);
    expect(a).toEqual(b);
  });

  it('scores related text higher than unrelated text', async () => {
    const [q, related, unrelated] = await provider.embed([
      'how many days of annual leave do I get',
      'Every employee receives 24 days of paid annual leave per year.',
      'The battery uses lithium iron phosphate cells.',
    ]);
    expect(cosine(q, related)).toBeGreaterThan(cosine(q, unrelated));
  });

  it('tokenizes with stop words removed and light stemming', () => {
    expect(tokenize('What are the Leaves, and the booking?')).toEqual(['leav', 'book']);
  });
});

describe('createEmbeddingProvider', () => {
  it('defaults to the local provider', () => {
    expect(createEmbeddingProvider(loadConfig({})).name).toBe('local');
  });

  it('requires an API key for OpenAI', () => {
    expect(() => createEmbeddingProvider(loadConfig({ EMBEDDING_PROVIDER: 'openai' }))).toThrow(/OPENAI_API_KEY/);
  });

  it('formats vectors for pgvector', () => {
    expect(toPgVector([0.5, -1])).toBe('[0.5000000,-1.0000000]');
  });
});
