import { execFile } from 'node:child_process';
import { access, mkdir, open, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { CASES_FOLDER, RECORDINGS } from '../cases/case.types.js';
import { NOT_RECORDED } from '../trial/trial.types.js';
import type { Checkout } from './run.types.js';

const run = promisify(execFile);

/** What the record of a run takes from the machine, and the files that a run writes. */
export class RunRecordClient {
  /** `folder` is the checkout that the command runs in. */
  constructor(private readonly folder: string) {}

  /**
   * What Git says of the checkout (EVL-30). The command has dropped `HOME` (EVL-28), so a global
   * ignore file is not read, and a file that only it hides counts as changed.
   */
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

  toRecordingFile(name: string, trial: number): string {
    const folder = join(this.folder, 'content', CASES_FOLDER, name);
    return join(folder, RECORDINGS, `${String(trial)}.json`);
  }

  async isTaken(file: string): Promise<boolean> {
    try {
      await access(file);
      return true;
    } catch {
      return false;
    }
  }

  /** Refuses a file that exists, and leaves none that it could not write whole (EVL-34, EVL-76). */
  async writeNew(file: string, text: string | Iterable<string>): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    // Fails where a file is there, which therefore stays.
    const handle = await open(file, 'wx');
    try {
      await handle.writeFile(text);
    } catch (error) {
      await rm(file);
      throw error;
    } finally {
      await handle.close();
    }
  }
}
