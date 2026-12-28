import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { turboPlanSchema, type PlannedTask } from './turbo-plan.schema.ts';

/** This unit's own Turbo: through pnpm, a base with another manifest is installed again first. */
const TURBO = fileURLToPath(import.meta.resolve('turbo'));
const MAX_OUTPUT = 256 * 1024 * 1024;

export class TurboClient {
  /** What Turbo would run for these tasks in the checked-out revision; a dry run executes nothing. */
  readTasks(names: readonly string[]): PlannedTask[] {
    const plan = execFileSync(
      process.execPath,
      [TURBO, 'run', ...names, '--dry=json'],
      {
        encoding: 'utf8',
        maxBuffer: MAX_OUTPUT,
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    return turboPlanSchema.parse(JSON.parse(plan)).tasks;
  }
}
