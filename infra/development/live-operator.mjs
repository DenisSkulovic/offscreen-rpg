// Shared operator helpers for local live activation commands (no network, migrator role only).
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evidenceDigest } from './live-funding.mjs';

export async function loadUsageAdmin(root) {
  const usage = join(root, 'packages/commerce/usage');
  const db = join(root, 'packages/foundation/db/dist/src/index.js');
  const { createDatabase, readDatabaseConfig } = await import(
    pathToFileURL(db).href
  );
  const { executeAdminCommand } = await import(
    pathToFileURL(join(usage, 'dist/src/admin.js')).href
  );
  const { canonicalDigest } = await import(
    pathToFileURL(join(usage, 'dist/src/schemas.js')).href
  );
  const database = createDatabase(
    readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  return {
    database,
    executeAdminCommand,
    canonicalDigest,
    async close() {
      await database.close();
    },
  };
}

export function stampCommand(command, operatorId, reason) {
  return {
    operatorId,
    reason,
    evidenceDigest: evidenceDigest(command.commandId, command.kind),
    ...command,
  };
}

export async function promptExactDigest(expected) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(
      `Type the configuration digest to approve (${expected}): `,
    );
    return answer.trim() === expected;
  } finally {
    rl.close();
  }
}

export async function promptYes(question) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(`${question} [y/N]: `);
    const normalized = answer.trim().toLowerCase();
    return normalized === 'y' || normalized === 'yes';
  } finally {
    rl.close();
  }
}

export async function loadStoryPlayLive(root) {
  const storyPlay = join(
    root,
    'packages/domain/story-play/dist/src/execution/index.js',
  );
  const quotes = join(
    root,
    'packages/domain/story-play/dist/src/commands/quotes.js',
  );
  const execution = await import(pathToFileURL(storyPlay).href);
  const quoteFns = await import(pathToFileURL(quotes).href);
  return { ...execution, ...quoteFns };
}