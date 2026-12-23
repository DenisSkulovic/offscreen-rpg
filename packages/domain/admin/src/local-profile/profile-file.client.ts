import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import {
  findFileProblem,
  MAX_PROFILE_BYTES,
  refuse,
} from './local-profile.rules.js';

/** The profile file on this machine's disk. */
export class ProfileFileClient {
  /** Reads only a regular file (not a link) owned by this user with mode 0600. */
  readPrivateFile(path: string): string {
    const file = this.open(path);
    try {
      const problem = findFileProblem(fstatSync(file), process.getuid?.());
      if (problem) {
        refuse(problem);
      }
      return this.readBounded(file);
    } finally {
      closeSync(file);
    }
  }

  private open(path: string): number {
    try {
      return openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch {
      return refuse('must be a readable regular file');
    }
  }

  private readBounded(file: number): string {
    // One spare byte shows that a file is over the limit.
    const buffer = Buffer.alloc(MAX_PROFILE_BYTES + 1);
    let length = 0;
    let count: number;
    do {
      count = readSync(file, buffer, length, buffer.length - length, null);
      length += count;
    } while (count > 0 && length < buffer.length);
    return buffer.toString('utf8', 0, length);
  }
}
