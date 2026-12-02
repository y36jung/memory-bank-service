/**
 * Unit tests for the read-only local storage driver (STORAGE_DRIVER=local),
 * which serves the demo deployment's committed documents from disk.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  resolveLocalPath,
  getLocalStreamWithLength,
  getLocalObjectBuffer,
  headLocalObject,
} from '../../../src/services/localStorage.js';

let root: string;
const KEY = 'users/u1/documents/d1/report.txt';
const CONTENT = 'hello demo';

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mb-local-storage-'));
  await mkdir(path.join(root, 'users/u1/documents/d1'), { recursive: true });
  await writeFile(path.join(root, KEY), CONTENT);
  // A file outside the root that traversal attempts would target.
  await writeFile(path.join(path.dirname(root), 'mb-outside-secret.txt'), 'secret');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(path.join(path.dirname(root), 'mb-outside-secret.txt'), { force: true });
});

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf-8');
}

describe('resolveLocalPath', () => {
  it('maps a storage key to a path under the root', () => {
    expect(resolveLocalPath(root, KEY)).toBe(path.join(root, KEY));
  });

  it('rejects keys that escape the root', () => {
    expect(resolveLocalPath(root, '../mb-outside-secret.txt')).toBeNull();
    expect(resolveLocalPath(root, 'users/u1/documents/d1/../../../../../etc/passwd')).toBeNull();
    expect(resolveLocalPath(root, '/etc/passwd')).toBeNull();
    expect(resolveLocalPath(root, '')).toBeNull();
  });
});

describe('getLocalStreamWithLength', () => {
  it('streams the file with its byte length', async () => {
    const { stream, contentLength } = await getLocalStreamWithLength(root, KEY);
    expect(contentLength).toBe(Buffer.byteLength(CONTENT));
    expect(await readAll(stream)).toBe(CONTENT);
  });

  it('throws S3_NOT_FOUND 404 for a missing key', async () => {
    await expect(getLocalStreamWithLength(root, 'users/u1/nope.txt')).rejects.toMatchObject({
      code: 'S3_NOT_FOUND',
      statusCode: 404,
    });
  });

  it('throws S3_NOT_FOUND 404 for a traversal key instead of reading outside the root', async () => {
    await expect(getLocalStreamWithLength(root, '../mb-outside-secret.txt')).rejects.toMatchObject({
      code: 'S3_NOT_FOUND',
    });
  });

  it('throws S3_NOT_FOUND 404 for a directory key', async () => {
    await expect(getLocalStreamWithLength(root, 'users/u1')).rejects.toMatchObject({
      code: 'S3_NOT_FOUND',
    });
  });
});

describe('getLocalObjectBuffer', () => {
  it('returns the file contents', async () => {
    expect((await getLocalObjectBuffer(root, KEY))?.toString('utf-8')).toBe(CONTENT);
  });

  it('returns null for missing or escaping keys', async () => {
    expect(await getLocalObjectBuffer(root, 'missing.txt')).toBeNull();
    expect(await getLocalObjectBuffer(root, '../mb-outside-secret.txt')).toBeNull();
  });
});

describe('headLocalObject', () => {
  it('returns the size, or null when missing', async () => {
    expect(await headLocalObject(root, KEY)).toBe(Buffer.byteLength(CONTENT));
    expect(await headLocalObject(root, 'missing.txt')).toBeNull();
  });
});
