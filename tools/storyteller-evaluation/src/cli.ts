#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';

import {
  failsCommand,
  readCommandLine,
  toLeftOutLine,
  toRecordOutcome,
  toTrialLine,
  toUnrecordedLine,
} from './command-line.rules.js';
import type { CommandLine } from './command-line.rules.js';
import type { Conclusion } from './run/run.types.js';

/** All that the command and the Temporal server may know of the shell (EVL-28). */
const KEPT = [
  'PATH',
  'DB_TEST_ADMIN_URL',
  'DB_TEST_MIGRATIONS',
  'TEMPORAL_CLI',
];
const INTERRUPTS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// The command is started in the root of the repository.
const command = readCommandLine(process.argv.slice(2));
if (command.kind === 'refused') {
  console.error(
    'Usage: pnpm evaluate check, or pnpm evaluate [--case <key>]... [--held-out] [--trials <n>] [--out <file>], or pnpm evaluate --replay [--case <key>]... [--held-out] [--out <file>]',
  );
  process.exitCode = 1;
} else if (
  command.kind === 'play' &&
  process.env.DB_TEST_ADMIN_URL === undefined
) {
  await startServices();
} else if (command.kind === 'play' && process.env.TEMPORAL_CLI === undefined) {
  refuse(['TEMPORAL_CLI: is not set']);
} else {
  for (const name of Object.keys(process.env)) {
    if (!KEPT.includes(name)) {
      Reflect.deleteProperty(process.env, name);
    }
  }
  // Temporal's server would otherwise ask the network for its newest version.
  process.env.TEMPORAL_VERSION_CHECK_DISABLED = '1';
  // What follows is loaded only now, so that no code sees what was removed.
  const contentFolder = join(process.cwd(), 'content');
  if (command.kind === 'check') {
    await checkCases(contentFolder);
  } else {
    await playCases(contentFolder, command);
  }
}

/** The same command again, between the start and the removal of the test services. */
async function startServices(): Promise<void> {
  // In a group of its own, which gets an interrupt from here once, and cleans up before this ends (EVL-68).
  const child = spawn(
    join(process.cwd(), 'scripts/with-test-services.sh'),
    [process.execPath, ...process.argv.slice(1)],
    { stdio: 'inherit', detached: true },
  );
  onInterrupt((signal) => {
    // A group that has ended takes no signal.
    if (child.pid !== undefined && child.exitCode === null) {
      process.kill(-child.pid, signal);
    }
  });
  await once(child, 'close');
  process.exitCode = child.exitCode ?? 1;
}

async function checkCases(contentFolder: string): Promise<void> {
  const { createCaseCatalog } = await import('./cases/case.module.js');
  for (const found of await createCaseCatalog(contentFolder).checkCases()) {
    if (found.kind === 'whole') {
      console.log(`${found.case.name}: whole`);
    } else {
      refuse(found.refusals.map((refusal) => `${found.name}: ${refusal}`));
    }
  }
}

async function playCases(
  contentFolder: string,
  {
    names,
    heldOut,
    trials,
    replay,
    out,
  }: Extract<CommandLine, { kind: 'play' }>,
): Promise<void> {
  const started = new Date().toISOString().replaceAll(':', '-');
  const file = out ?? `out/evaluation/${started}.json`;
  const interrupt = new AbortController();
  onInterrupt(() => {
    interrupt.abort();
    process.exitCode = 1;
  });
  const { createTestDatabase } = await import('@offscreen/db/test-database');
  const { createEvaluationRun } = await import('./evaluation.module.js');
  const run = await createEvaluationRun({
    contentFolder,
    temporalCli: process.env.TEMPORAL_CLI ?? '',
    logger: console,
    openDatabase: createTestDatabase,
    interrupted: interrupt.signal,
  }).playCases({
    names,
    heldOut,
    trials,
    replay,
    file,
    interrupted: interrupt.signal,
  });
  if (run.kind === 'refused') {
    refuse(run.refusals);
    return;
  }
  console.log(
    replay
      ? 'The answers were recorded: this shows that the recordings replay, and nothing about the writing.'
      : 'The answers were invented: this shows that the cases can be played, and nothing about the writing.',
  );
  for (const line of [
    toLeftOutLine(run.leftOut),
    toUnrecordedLine(run.unrecorded),
  ]) {
    if (line !== undefined) {
      console.log(line);
    }
  }
  for await (const played of run.trials) {
    console.log(toTrialLine(played));
    if (failsCommand(played)) {
      process.exitCode = 1;
    }
  }
  await writeRecord(file, run.conclude);
}

/** Writes the record, and says where it is and how much of the run it holds. */
async function writeRecord(
  file: string,
  conclude: () => Promise<Conclusion>,
): Promise<void> {
  try {
    const { line, fails } = toRecordOutcome(file, await conclude());
    console.log(line);
    if (fails) {
      process.exitCode = 1;
    }
  } catch (error) {
    refuse([String(error)]);
  }
}

function onInterrupt(act: (signal: NodeJS.Signals) => void): void {
  for (const signal of INTERRUPTS) {
    process.on(signal, act);
  }
}

function refuse(refusals: readonly string[]): void {
  for (const refusal of refusals) {
    console.error(refusal);
    process.exitCode = 1;
  }
}
