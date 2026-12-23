#!/usr/bin/env node
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createStorytellerServices } from '@offscreen/storyteller';
import { parseArgs, type Command } from './args.js';
import { validateReleaseTree } from './validate-release-tree.js';
import { ReleaseValidationError } from './read-bounded.js';
import { availabilityOutcome, publishAll, unexpected } from './outcome.js';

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
    const { builtins } = createStorytellerServices();
    const ok = await publishAll(
      {
        publish: (context, profile) =>
          builtins.publish(database.db, context, profile),
        readRelease: (key, sourceSequence) =>
          builtins.readRelease(database.db, key, sourceSequence),
      },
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
    const { builtins } = createStorytellerServices();
    const result = await builtins.setArchived(database.db, key, archived);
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
