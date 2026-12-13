import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { AppConfig } from '../config/app-config.js';

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

/** Reads uploaded files. Laravel writes them; the AI service only reads. */
export interface ObjectStorage {
  get(path: string): Promise<Buffer>;
}

export class S3Storage implements ObjectStorage {
  private readonly client: S3Client;

  constructor(private readonly config: AppConfig['storage']['s3']) {
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async get(path: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: path }));
    if (!res.Body) throw new Error(`Empty object: ${path}`);
    return Buffer.from(await res.Body.transformToByteArray());
  }
}

/** Reads from a local folder. Used by tests and the evaluation script. */
export class LocalStorage implements ObjectStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async get(path: string): Promise<Buffer> {
    const full = resolve(this.root, path);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error('Path escapes storage root');
    }
    return readFile(full);
  }
}

export function createObjectStorage(config: AppConfig['storage']): ObjectStorage {
  return config.driver === 'local' ? new LocalStorage(config.localRoot) : new S3Storage(config.s3);
}
