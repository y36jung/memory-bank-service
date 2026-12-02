/**
 * sync-demo-files.ts
 *
 * Populates the local storage directory (STORAGE_DRIVER=local) from a folder of
 * original documents. Each file is matched to its `documents` row by
 * `original_name` and copied to `<LOCAL_STORAGE_DIR>/<storage_key>`, so the
 * existing storage keys keep working without any database change.
 *
 * Usage:
 *   tsx --env-file=.env.beta.local scripts/sync-demo-files.ts <sourceDir> [userEmail]
 *
 * userEmail defaults to demo@memory-bank.com. Read-only against Postgres.
 * Fails (writes nothing) if any document has no source file, or if a filename
 * matches more than one document — those need resolving by hand.
 */

import { copyFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

async function main(): Promise<void> {
  const [sourceDir, email = 'demo@memory-bank.com'] = process.argv.slice(2);
  if (!sourceDir) {
    console.error('Usage: tsx scripts/sync-demo-files.ts <sourceDir> [userEmail]');
    process.exit(1);
  }
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const targetRoot = path.resolve(process.env['LOCAL_STORAGE_DIR'] ?? 'demo-files');

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  let rows: { original_name: string; storage_key: string | null }[];
  try {
    await client.query('SET default_transaction_read_only = on');
    const result = await client.query<{ original_name: string; storage_key: string | null }>(
      `SELECT d.original_name, d.storage_key
         FROM documents d JOIN users u ON u.id = d.user_id
        WHERE u.email = $1
        ORDER BY d.original_name`,
      [email],
    );
    rows = result.rows;
  } finally {
    await client.end();
  }

  const sourceFiles = new Set(await readdir(sourceDir));
  const nameCounts = new Map<string, number>();
  for (const r of rows) nameCounts.set(r.original_name, (nameCounts.get(r.original_name) ?? 0) + 1);

  const problems: string[] = [];
  for (const r of rows) {
    if (!r.storage_key) problems.push(`${r.original_name}: no storage_key in the database`);
    else if ((nameCounts.get(r.original_name) ?? 0) > 1)
      problems.push(`${r.original_name}: matches more than one document`);
    else if (!sourceFiles.has(r.original_name))
      problems.push(`${r.original_name}: not found in ${sourceDir}`);
  }
  if (problems.length > 0) {
    console.error(`Nothing copied. Resolve these first:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }

  for (const r of rows) {
    const dest = path.resolve(targetRoot, r.storage_key as string);
    if (!dest.startsWith(targetRoot + path.sep)) {
      throw new Error(`storage_key escapes the target directory: ${r.storage_key}`);
    }
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(path.join(sourceDir, r.original_name), dest);
    console.log(`copied ${r.original_name} -> ${path.relative(process.cwd(), dest)}`);
  }

  const unused = [...sourceFiles].filter((f) => !nameCounts.has(f));
  if (unused.length > 0) console.log(`Not matched to any document (skipped): ${unused.join(', ')}`);
  console.log(`Done: ${rows.length} file(s) for ${email}.`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
