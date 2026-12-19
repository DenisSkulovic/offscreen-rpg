#!/usr/bin/env node
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  builtinManifestSchema,
  setBuiltinAvailability,
} from '@offscreen/storyteller';
import { validateReleaseTree } from './validate-release-tree.js';
import { ReleaseValidationError } from './read-bounded.js';
import { availabilityOutcome, publishAll, unexpected } from './outcome.js';

const COMMANDS = ['check', 'publish', 'archive', 'restore'] as const;
type Command = (typeof COMMANDS)[number];

function usage(): string {
  return [
    'Usage:',
    '  storyteller-publish check <content-dir>',
    '  storyteller-publish publish <content-dir> --operator <id> [--source-ref <sha>]',
    '  storyteller-publish archive <key> --operator <id>',
    '  storyteller-publish restore <key> --operator <id>',
  ].join('\n');
}

function parseFlags(command: Command, rest: string[]) {
  let operator: string | undefined;
  let sourceRef: string | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === '--operator') {
      operator = rest[index + 1];
      index += 1;
    } else if (token === '--source-ref' && command === 'publish') {
      sourceRef = rest[index + 1] ?? '';
      index += 1;
    } else {
      throw new Error(`unknown argument: ${String(token)}`);
    }
  }
  return { operator, sourceRef };
}

function checkFlagValues(
  command: Command,
  target: string,
  { operator, sourceRef }: ReturnType<typeof parseFlags>,
): void {
  if (command !== 'check' && !operator) {
    throw new Error(`${command} requires --operator <id>`);
  }
  // `builtin:<operator>` is stored as the revision author, within 256 characters.
  if (operator !== undefined && operator.length > 248) {
    throw new Error('--operator must be at most 248 characters');
  }
  if (sourceRef !== null && (sourceRef.length < 1 || sourceRef.length > 256)) {
    throw new Error('--source-ref must be 1 to 256 characters');
  }
  checkKey(command, target);
}

function checkKey(command: Command, target: string): void {
  const takesKey = command === 'archive' || command === 'restore';
  if (takesKey && !builtinManifestSchema.shape.key.safeParse(target).success) {
    throw new Error(`invalid built-in key: ${JSON.stringify(target)}`);
  }
}

function parseArgs(argv: string[]) {
  const [name, target, ...rest] = argv;
  const command = COMMANDS.find((candidate) => candidate === name);
  if (!command || !target) {
    throw new Error(usage());
  }
  const flags = parseFlags(command, rest);
  checkFlagValues(command, target, flags);
  const { operator, sourceRef } = flags;
  return { command, target, operator: operator ?? '', sourceRef };
}
async function runCheck(rootDir: string): Promise<number> {
  const result = await validateReleaseTree(rootDir);
  if (!result.ok) {
    const message =
      result.error instanceof ReleaseValidationError
        ? `${result.error.code}: ${result.error.message}`
        : result.error.message;
    console.error(message);
    return 1;
  }
  for (const profile of result.profiles) {
    console.log(
      JSON.stringify({
        key: profile.manifest.key,
        sourceSequence: profile.manifest.sourceSequence,
        manifestDigest: profile.manifestDigest,
      }),
    );
  }
  return 0;
}

async function runPublish(
  rootDir: string,
  operator: string,
  sourceRef: string | null,
): Promise<number> {
  const validated = await validateReleaseTree(rootDir);
  if (!validated.ok) {
    const message =
      validated.error instanceof ReleaseValidationError
        ? `${validated.error.code}: ${validated.error.message}`
        : validated.error.message;
    console.error(message);
    return 1;
  }

  const database = openDatabase();
  if (!database) {
    return 1;
  }
  try {
    const ok = await publishAll(
      database.db,
      { operator, sourceRef },
      validated.profiles,
      {
        report: (outcome) => {
          console.log(outcome.line);
        },
      },
    );
    return ok ? 0 : 1;
  } finally {
    await database.close();
  }
}

/** Archive or restore one built-in; an uncertain outcome is reported, never replayed. */
async function runAvailability(
  key: string,
  operator: string,
  archived: boolean,
): Promise<number> {
  const database = openDatabase();
  if (!database) {
    return 1;
  }
  try {
    const result = await setBuiltinAvailability(database.db, key, archived);
    const outcome = availabilityOutcome(key, operator, result);
    console.log(outcome.line);
    return outcome.ok ? 0 : 1;
  } finally {
    await database.close();
  }
}

/** The database, or undefined after printing which settings are invalid (names only, no values). */
function openDatabase() {
  let config;
  try {
    config = readDatabaseConfig(process.env, 'storyteller-publish');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return undefined;
  }
  return createDatabase(config, () => {
    void 0;
  });
}

async function run(
  command: Command,
  target: string,
  operator: string,
  sourceRef: string | null,
): Promise<number> {
  switch (command) {
    case 'check':
      return runCheck(target);
    case 'publish':
      return runPublish(target, operator, sourceRef);
    case 'archive':
    case 'restore':
      return runAvailability(target, operator, command === 'archive');
  }
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    // Usage and argument errors are this command's own text.
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  const { command, target, operator, sourceRef } = args;
  try {
    process.exitCode = await run(command, target, operator, sourceRef);
  } catch (error) {
    // Database-bearing paths: never the message, which can carry query parameters.
    console.error(unexpected(command, error).line);
    process.exitCode = 1;
  }
}

await main();
