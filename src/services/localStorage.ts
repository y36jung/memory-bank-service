import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { AppError } from '../lib/errors.js';

/**
 * Read-only file storage backed by a directory on local disk. A storage key
 * maps to `<root>/<key>`, so files keep the same keys they had in S3 and
 * `documents.storage_key` needs no migration.
 *
 * Used when STORAGE_DRIVER=local (the demo deployment, whose fixed document
 * set is committed to the repo). Writes are not supported — see storage.ts.
 */

/**
 * Resolves a storage key to an absolute path inside `root`, or null if the key
 * would escape it. Keys embed the uploaded filename verbatim (see
 * buildDocumentStorageKey), so `..` segments must not reach outside the root.
 */
export function resolveLocalPath(root: string, key: string): string | null {
  const base = path.resolve(root);
  const full = path.resolve(base, key);
  if (!full.startsWith(base + path.sep)) return null;
  return full;
}

function isNotFound(err: unknown): boolean {
  const code = (err as { code?: string }).code;
  return code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR';
}

async function fileSize(root: string, key: string): Promise<number | null> {
  const full = resolveLocalPath(root, key);
  if (!full) return null;
  try {
    const s = await stat(full);
    return s.isFile() ? s.size : null;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Same contract as the S3 version: throws AppError('S3_NOT_FOUND', 404) if missing. */
export async function getLocalStreamWithLength(
  root: string,
  key: string,
): Promise<{ stream: Readable; contentLength: number | null }> {
  const size = await fileSize(root, key);
  const full = resolveLocalPath(root, key);
  if (size == null || !full) throw new AppError('S3_NOT_FOUND', 'Object not found', 404);
  return { stream: createReadStream(full), contentLength: size };
}

/** Same contract as the S3 version: returns null if missing. */
export async function getLocalObjectBuffer(root: string, key: string): Promise<Buffer | null> {
  if ((await fileSize(root, key)) == null) return null;
  return readFile(resolveLocalPath(root, key) as string);
}

/** Same contract as the S3 version: size in bytes, or null if missing. */
export async function headLocalObject(root: string, key: string): Promise<number | null> {
  return fileSize(root, key);
}
