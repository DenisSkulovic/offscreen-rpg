#!/usr/bin/env node
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { migrationsDir, toolRoot, validateHistory } from './check-history.mjs';

/** Started directly: `pnpm exec` takes as long to start as the Kit itself. */
const KIT = path.join(toolRoot, 'node_modules/drizzle-kit/bin.cjs');

export function inventory(folder) {
  const out = {};
  function visit(dir, prefix) {
    for (const name of readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const relative = prefix + name;
      const stat = lstatSync(file);
      if (stat.isDirectory()) {
        out[relative + '/'] = 'directory';
        visit(file, relative + '/');
      } else if (stat.isFile()) {
        out[relative] = createHash('sha256')
          .update(readFileSync(file))
          .digest('hex');
      } else throw new Error(`unexpected migration entry: ${relative}`);
    }
  }
  if (!lstatSync(folder).isDirectory())
    throw new Error('migration root not a directory');
  visit(folder, '');
  return out;
}

// Config paths relative to the tool cwd: the installed 0.31.10 specimen proved
// this layout. No env file or database connection is used by check/generate.
async function runKit(command, config, args = []) {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.DATABASE_TEST_URL;
  try {
    await promisify(execFile)(
      process.execPath,
      [KIT, command, `--config=${config}`, ...args],
      { cwd: toolRoot, env, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
    );
  } catch (cause) {
    throw new Error(
      `drizzle-kit ${command} failed (status ${cause.code}, signal ${cause.signal})`,
      { cause },
    );
  }
}

function writeConfig(file, out, schema) {
  const rel = (p) => './' + path.relative(toolRoot, p);
  writeFileSync(
    file,
    `export default { dialect: 'postgresql', schema: ${JSON.stringify(rel(schema))}, out: ${JSON.stringify(rel(out))} };\n`,
  );
}

function copyHistory(folder, history, before) {
  cpSync(folder, history, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  deepStrictEqual(inventory(history), before, 'scratch history copy mismatch');
}

function checkFreshGeneration({ fresh, terminal, canonicalSnapshotDigest }) {
  const { journal, terminal: generated, terminalName } = validateHistory(fresh);
  strictEqual(
    journal.entries.length,
    1,
    'fresh generation did not create exactly one migration',
  );
  strictEqual(journal.entries[0].tag, '0000_rolling_schema_check');
  strictEqual(terminalName, '0000_snapshot.json');
  deepStrictEqual(
    Object.keys(inventory(fresh)).sort(),
    [
      '0000_rolling_schema_check.sql',
      'meta/',
      'meta/0000_snapshot.json',
      'meta/_journal.json',
    ].sort(),
    'unexpected fresh-generation inventory',
  );
  strictEqual(
    canonicalSnapshotDigest(generated),
    canonicalSnapshotDigest(terminal),
    'fresh declaration digest differs from terminal snapshot',
  );
}

/** Kit accepts the history, and finds nothing to add to it. */
async function checkHistory({ kit, config, history, before }) {
  await kit('check', config);
  deepStrictEqual(inventory(history), before, 'Kit check modified history');
  await kit('generate', config);
  deepStrictEqual(
    inventory(history),
    before,
    'unchanged generation modified history',
  );
}

export async function checkSchema({
  folder = migrationsDir,
  schema = path.join(toolRoot, 'src/index.ts'),
  kit = runKit,
} = {}) {
  const before = inventory(folder);
  const { terminal } = validateHistory(folder);
  const scratch = mkdtempSync(path.join(toolRoot, '.check-schema-'));
  try {
    const { canonicalSnapshotDigest } =
      await import('../dist/src/canonical-snapshot.rules.js');
    const history = path.join(scratch, 'history');
    const fresh = path.join(scratch, 'fresh');
    const config = path.join(scratch, 'drizzle.config.ts');
    const freshConfig = path.join(scratch, 'drizzle-fresh.config.ts');
    copyHistory(folder, history, before);
    writeConfig(config, history, schema);
    writeConfig(freshConfig, fresh, schema);
    // The fresh history has its own folder, so the two orders do not meet.
    await Promise.all([
      checkHistory({ kit, config, history, before }),
      kit('generate', freshConfig, ['--name=rolling_schema_check']),
    ]);
    checkFreshGeneration({ fresh, terminal, canonicalSnapshotDigest });
  } finally {
    // No prefix-wide cleanup; only remove the directory allocated by this call.
    try {
      rmSync(scratch, { recursive: true, force: true });
    } finally {
      deepStrictEqual(
        inventory(folder),
        before,
        'original migration inventory changed',
      );
    }
  }
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  checkSchema()
    .then(() =>
      console.log(
        'check:schema ok (rolling terminal snapshot and no-op generation match)',
      ),
    )
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
