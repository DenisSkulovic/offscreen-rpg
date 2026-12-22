import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const guard = import.meta.resolve('@offscreen/config/unit-test/guard');

/** The command's arguments; an option it does not name could lift the limit, so it is refused. */
export function allowedArguments(command, allowed) {
  const args = process.argv.slice(2);
  const other = args.find((arg) => arg.startsWith('-') && !allowed.test(arg));
  if (other) throw new Error(`${command} refuses ${other}`);
  return args;
}

/** Runs a test runner with the guard in every process that runs tests, and sets the exit status. */
export function runGuarded(command, args) {
  const folder = mkdtempSync(join(tmpdir(), 'unit-test-'));
  const record = join(folder, 'refusals');
  writeFileSync(record, '');
  try {
    const { status, error } = spawnSync(process.execPath, args, {
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${guard}`,
        UNIT_TEST_COMMAND: String(process.pid),
        UNIT_TEST_REFUSALS: record,
      },
    });
    if (error) console.error(`${command}: cannot run node: ${error.message}`);
    const refusals = new Set(
      readFileSync(record, 'utf8').split('\n').filter(Boolean),
    );
    if (refusals.size > 0)
      console.error(
        `\nUnit tests reach outside the process. Stub it, or move them to the integration tests:\n${[...refusals].map((line) => `  ${line}\n`).join('')}`,
      );
    process.exitCode = status || (refusals.size > 0 ? 1 : (status ?? 1));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
