// The private files and directories of a checkout: exclusive creation, and reads that refuse what another
// user could have written or read. Error messages never carry file contents.
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  writeSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import { relative } from 'node:path';
import process from 'node:process';
import { codeOf } from '../errors.ts';

const MAX_PRIVATE_FILE_BYTES = 16384;

/** Whether anything has this name, a broken link included. */
export function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** Exclusive no-follow create with an exact final mode (independent of umask). */
export function writeExclusive(path: string, text: string, mode: number): void {
  const fd = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    mode,
  );
  try {
    fchmodSync(fd, mode);
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

/** Whether this user owns it; without user ids, everything counts as theirs. */
export function owned(stat: Stats): boolean {
  return typeof process.getuid !== 'function' || stat.uid === process.getuid();
}

/** Requires a real directory of this user. */
export function ownDirectory(path: string, label: string): Stats {
  let stat: Stats;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${label} must be a real directory`);
  }
  if (!owned(stat)) {
    throw new Error(`${label} must be owned by this user`);
  }
  return stat;
}

/** The command that gives a file or folder its rights, as seen from where this command runs. */
export const chmodAdvice = (path: string, mode: string): string =>
  `run: chmod ${mode} ${relative(process.cwd(), path)}`;

/** Requires a real directory of this user that nobody else can open. */
export function privateDirectory(path: string, label: string): void {
  if ((ownDirectory(path, label).mode & 0o077) !== 0) {
    throw new Error(
      `${label} must not be accessible by group or others; ${chmodAdvice(path, '700')}`,
    );
  }
}

/** A no-follow descriptor to read the file through; a refusal says whether it is there at all. */
function openPrivate(path: string, label: string): number {
  try {
    return openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    const code = codeOf(error);
    if (code === 'ENOENT') {
      throw new Error(`${label} is missing`, { cause: error });
    }
    const advice = code === 'EACCES' ? `; ${chmodAdvice(path, '600')}` : '';
    throw new Error(`${label} must be a readable regular file${advice}`, {
      cause: error,
    });
  }
}

/**
 * Read one regular owned private file through a no-follow descriptor. The mode must be exactly
 * 0600 or 0400; the read is bounded and the descriptor is always closed.
 */
export function readPrivateFile(path: string, label: string): string {
  const fd = openPrivate(path, label);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error(`${label} must be a regular file`);
    }
    if (!owned(stat)) {
      throw new Error(`${label} must be owned by this user`);
    }
    if ((stat.mode & 0o077) !== 0) {
      throw new Error(
        `${label} must not be readable by group or others; ${chmodAdvice(path, '600')}`,
      );
    }
    if ((stat.mode & 0o777) !== 0o600 && (stat.mode & 0o777) !== 0o400) {
      throw new Error(
        `${label} must have mode 0600 or 0400; ${chmodAdvice(path, '600')}`,
      );
    }
    if (stat.size > MAX_PRIVATE_FILE_BYTES) {
      throw new Error(`${label} is too large`);
    }
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) {
        break;
      }
      offset += count;
    }
    return buffer.subarray(0, offset).toString('utf8');
  } finally {
    closeSync(fd);
  }
}
