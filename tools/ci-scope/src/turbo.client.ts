import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { turboPlanSchema, type PlannedTask } from './turbo-plan.schema.ts';

/** This unit's own Turbo: through pnpm, a base with another manifest is installed again first. */
const TURBO = path.join(import.meta.dirname, '../node_modules/.bin/turbo');
const MAX_OUTPUT = 256 * 1024 * 1024;

export class TurboClient {
  /** What Turbo would run for these tasks in the checked-out revision; a dry run executes nothing. */
  readTasks(names: readonly string[]): PlannedTask[] {
    const plan = execFileSync(TURBO, ['run', ...names, '--dry=json'], {
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    return turboPlanSchema.parse(JSON.parse(plan)).tasks;
  }
}
