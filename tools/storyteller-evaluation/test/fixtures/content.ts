import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished } from 'vitest';

import {
  answerSchema,
  evaluationCaseSchema as caseSchema,
} from '../../src/cases/case.schema.js';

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

/** The committed cases that are held out, or those that are not, by name. */
export function listCases(heldOut: boolean): string[] {
  const folder = join(REPOSITORY, CASES);
  return readdirSync(folder)
    .filter((name) => {
      const file = join(folder, name, 'case.json');
      return (
        caseSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).heldOut ===
        heldOut
      );
    })
    .toSorted();
}

/** One of the two halves in which CI plays the open cases, whatever cases there are. */
export function listOpenHalf(half: 0 | 1): string[] {
  return listCases(false).filter((_, at) => at % 2 === half);
}

/** Starts the built command to play every case, and gives its process. */
export function startEvaluate(
  folder: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
) {
  return spawn(process.execPath, [COMMAND, ...args], {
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

/** Ends the story with the passage of the last measured step, so that it offers no option. */
export function endStory(folder: string): void {
  const file = join(folder, 'answers/meets.json');
  const answer = answerSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  const input = answer.at(-1)?.at(-1)?.calls[0]?.input;
  if (input) {
    delete input.options;
    input.ends = true;
  }
  writeFileSync(file, JSON.stringify(answer));
}

const { PATH, DB_TEST_ADMIN_URL, DB_TEST_MIGRATIONS, TEMPORAL_CLI } =
  process.env;
export const SERVICES = {
  PATH,
  DB_TEST_ADMIN_URL,
  DB_TEST_MIGRATIONS,
  TEMPORAL_CLI,
};

export const WARNING =
  'The answers were invented: this shows that the cases can be played, and nothing about the writing.\n';

/** A Temporal CLI that first writes down its process and the names of the variables that it was started with. */
export function makeListeningCli(folder: string) {
  const command = join(folder, 'temporal');
  const names = join(folder, 'names');
  const id = join(folder, 'id');
  writeFileSync(
    command,
    [
      '#!/bin/sh',
      `echo $$ > ${id}`,
      `tr '\\0' '\\n' < /proc/$$/environ | cut -d= -f1 | sort > ${names}`,
      `exec ${String(TEMPORAL_CLI)} "$@"`,
    ].join('\n'),
  );
  chmodSync(command, 0o755);
  return {
    command,
    readNames: () => readFileSync(names, 'utf8').split('\n'),
    readId: () => Number(readFileSync(id, 'utf8')),
  };
}

/** A file for a record, in a folder that is removed after the test. */
export function makeRecordFile(): string {
  const folder = mkdtempSync(join(tmpdir(), 'storyteller-evaluation-out-'));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return join(folder, 'run.json');
}
