import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished } from 'vitest';

const COMMAND = join(import.meta.dirname, '../../dist/src/cli.js');
const CASES = 'content/storyteller-evaluation/cases';

export const REPOSITORY = join(import.meta.dirname, '../../../..');

/** Runs the built command in a folder, with no environment variable at all. */
export function runEvaluate(folder: string, args: readonly string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [COMMAND, ...args],
    { cwd: folder, env: {}, encoding: 'utf8' },
  );
  return { status, stdout, stderr };
}

/** A root with the built-in Storytellers and whole cases of these names, removed after the test. */
export function makeRoot(names: readonly string[]) {
  const root = mkdtempSync(join(tmpdir(), 'storyteller-evaluation-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const profiles = 'content/storyteller/profiles';
  cpSync(join(REPOSITORY, profiles), join(root, profiles), { recursive: true });
  for (const name of names) {
    cpSync(join(REPOSITORY, CASES, 'one-word-story'), join(root, CASES, name), {
      recursive: true,
    });
  }
  return { root, cases: join(root, CASES) };
}
