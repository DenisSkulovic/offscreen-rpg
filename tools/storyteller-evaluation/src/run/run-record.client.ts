import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

import { NOT_RECORDED } from '../trial/trial.types.js';
import type { Checkout } from './run.types.js';

const run = promisify(execFile);

/** What the record of a run takes from the machine, and the file that it becomes. */
export class RunRecordClient {
  /** `folder` is the checkout that the command runs in. */
  constructor(private readonly folder: string) {}

  /** What Git says of the checkout (EVL-30). */
  async readCheckout(): Promise<Checkout> {
    try {
      const options = { cwd: this.folder };
      const head = await run('git', ['rev-parse', 'HEAD'], options);
      const status = await run('git', ['status', '--porcelain'], options);
      return { commit: head.stdout.trim(), changed: status.stdout !== '' };
    } catch {
      return { commit: NOT_RECORDED, changed: NOT_RECORDED };
    }
  }

  /** Refuses a file that exists (EVL-34). */
  async writeNew(file: string, text: string): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text, { flag: 'wx' });
  }
}
