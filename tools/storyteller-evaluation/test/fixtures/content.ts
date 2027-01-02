import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished } from 'vitest';

import { answerSchema } from '../../src/cases/case.schema.js';

const COMMAND = join(import.meta.dirname, '../../dist/src/cli.js');
const CASES = 'content/storyteller-evaluation/cases';

export const REPOSITORY = join(import.meta.dirname, '../../../..');

/** Runs the built command in a folder, with no environment variable but those given. */
export function runEvaluate(
  folder: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = {},
) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [COMMAND, ...args],
    { cwd: folder, env, encoding: 'utf8' },
  );
  return { status, stdout, stderr };
}

/** Starts the built command to play every case, and gives its process. */
export function startEvaluate(
  folder: string,
  env: Readonly<Record<string, string | undefined>>,
) {
  return spawn(process.execPath, [COMMAND], {
    cwd: folder,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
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

/** Takes the last reply of the first measured step out of the answer of a case. */
export function dropLastReply(folder: string): void {
  const file = join(folder, 'answers/meets.json');
  const answer = answerSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  answer[0]?.pop();
  writeFileSync(file, JSON.stringify(answer));
}
