#!/usr/bin/env node
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  publishBuiltinProfile,
  readRelease,
  type PublishBuiltinResult,
} from '@offscreen/storyteller';
import { validateReleaseTree } from './validate-release-tree.js';
import { ReleaseValidationError } from './read-bounded.js';

function usage(): string {
  return [
    'Usage:',
    '  storyteller-publish check <content-dir>',
    '  storyteller-publish publish <content-dir> --operator <id> [--source-ref <sha>]',
  ].join('\n');
}

function parseArgs(argv: string[]) {
  const [command, rootDir, ...rest] = argv;
  if (!command || (command !== 'check' && command !== 'publish') || !rootDir) {
    throw new Error(usage());
  }
  let operator: string | undefined;
  let sourceRef: string | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === '--operator') {
      operator = rest[index + 1];
      index += 1;
      continue;
    }
    if (token === '--source-ref') {
      sourceRef = rest[index + 1] ?? '';
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${token}`);
  }
  // `builtin:<operator>` is stored as the revision author, within 256 characters.
  if (operator !== undefined && operator.length > 248) {
    throw new Error('--operator must be at most 248 characters');
  }
  if (sourceRef !== null && (sourceRef.length < 1 || sourceRef.length > 256)) {
    throw new Error('--source-ref must be 1 to 256 characters');
  }
  return { command, rootDir, operator, sourceRef };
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

async function resolveUnknown(
  db: ReturnType<typeof createDatabase>['db'],
  key: string,
  sourceSequence: number,
  manifestDigest: string,
): Promise<PublishBuiltinResult['status']> {
  const release = await readRelease(db, key, sourceSequence);
  if (release && release.manifestDigest === manifestDigest) {
    return 'replayed';
  }
  return 'unknown';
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

  const database = createDatabase(readDatabaseConfig(process.env), () => {});
  const context = { operator, sourceRef };
  let exitCode = 0;

  try {
    for (const profile of validated.profiles) {
      const key = profile.manifest.key;
      // One profile's failure, including a failed resolution, never hides the others.
      try {
        const outcome = await publishBuiltinProfile(database.db, context, {
          manifest: profile.manifest,
          body: profile.body,
          skills: profile.skills,
        });

        let status: PublishBuiltinResult['status'] = outcome.status;
        if (status === 'unknown') {
          status = await resolveUnknown(
            database.db,
            key,
            profile.manifest.sourceSequence,
            profile.manifestDigest,
          );
        }

        let label: string;
        if (status === 'published' || status === 'replayed') {
          label = status;
        } else if (outcome.status === 'refused') {
          label = `refused:${outcome.code}`;
        } else {
          label = 'unknown';
        }

        console.log(`${key} ${label}`);
        if (status !== 'published' && status !== 'replayed') {
          exitCode = 1;
        }
      } catch (error) {
        console.log(`${key} unknown`);
        console.error(error instanceof Error ? error.message : String(error));
        exitCode = 1;
      }
    }
  } finally {
    await database.close();
  }

  return exitCode;
}

async function main() {
  try {
    const { command, rootDir, operator, sourceRef } = parseArgs(
      process.argv.slice(2),
    );
    if (command === 'check') {
      process.exitCode = await runCheck(rootDir);
      return;
    }
    if (!operator) {
      throw new Error('publish requires --operator <id>');
    }
    process.exitCode = await runPublish(rootDir, operator, sourceRef);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

await main();