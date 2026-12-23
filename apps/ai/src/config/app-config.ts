/**
 * Typed configuration, read once from environment variables.
 * Everything defaults to fully local providers, so the service runs with no API keys.
 */
export const APP_CONFIG = Symbol('APP_CONFIG');

export type EmbeddingProviderName = 'local' | 'openai' | 'ollama';
export type LlmProviderName = 'local' | 'openai' | 'anthropic' | 'ollama';

export interface AppConfig {
  serviceSecret: string;
  databaseUrl: string;
  storage: {
    driver: 's3' | 'local';
    localRoot: string;
    s3: {
      endpoint?: string;
      region: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      forcePathStyle: boolean;
    };
  };
  embeddings: {
    provider: EmbeddingProviderName;
    model: string;
    dimensions: number;
  };
  llm: {
    provider: LlmProviderName;
    model: string;
    maxTokens: number;
  };
  openai: { apiKey: string; baseUrl: string };
  anthropic: { apiKey: string; baseUrl: string };
  ollama: { baseUrl: string };
  chunking: { maxTokens: number; overlapTokens: number };
  ingestConcurrency: number;
  retrievalTopK: number;
}

const DEFAULT_EMBEDDING_MODEL: Record<EmbeddingProviderName, string> = {
  local: 'hashing-v1',
  openai: 'text-embedding-3-small',
  ollama: 'nomic-embed-text',
};

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  if (!value) return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(`Invalid value "${value}". Expected one of: ${allowed.join(', ')}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const embeddingProvider = oneOf(env.EMBEDDING_PROVIDER, ['local', 'openai', 'ollama'] as const, 'local');
  const llmProvider = oneOf(env.LLM_PROVIDER, ['local', 'openai', 'anthropic', 'ollama'] as const, 'local');

  return {
    serviceSecret: env.AI_SERVICE_SECRET ?? '',
    databaseUrl: env.DATABASE_URL ?? 'postgres://docmind:docmind@localhost:5432/docmind',
    storage: {
      driver: oneOf(env.STORAGE_DRIVER, ['s3', 'local'] as const, 's3'),
      localRoot: env.LOCAL_STORAGE_ROOT ?? './storage',
      s3: {
        endpoint: env.S3_ENDPOINT || undefined,
        region: env.S3_REGION ?? 'us-east-1',
        bucket: env.S3_BUCKET ?? 'docmind',
        accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
        forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? 'true') === 'true',
      },
    },
    embeddings: {
      provider: embeddingProvider,
      model: env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL[embeddingProvider],
      dimensions: int(env.EMBEDDING_DIMENSIONS, 1536),
    },
    llm: {
      provider: llmProvider,
      // Model names change often: set LLM_MODEL from your provider's docs.
      model: env.LLM_MODEL || (llmProvider === 'local' ? 'extractive-v1' : ''),
      // Anthropic models think before they answer, and that counts toward this limit, so it needs headroom.
      maxTokens: int(env.LLM_MAX_TOKENS, llmProvider === 'anthropic' ? 16_000 : 700),
    },
    openai: {
      apiKey: env.OPENAI_API_KEY ?? '',
      baseUrl: (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, ''),
    },
    anthropic: {
      apiKey: env.ANTHROPIC_API_KEY ?? '',
      baseUrl: (env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com/v1').replace(/\/$/, ''),
    },
    ollama: { baseUrl: (env.OLLAMA_BASE_URL ?? 'http://localhost:11434').replace(/\/$/, '') },
    chunking: {
      maxTokens: int(env.CHUNK_MAX_TOKENS, 800),
      overlapTokens: int(env.CHUNK_OVERLAP_TOKENS, 100),
    },
    ingestConcurrency: int(env.INGEST_CONCURRENCY, 2),
    retrievalTopK: int(env.RETRIEVAL_TOP_K, 6),
  };
}
