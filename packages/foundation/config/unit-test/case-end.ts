import { after } from 'node:test';
import process from 'node:process';

/** Where the setup file of `@offscreen/config/vitest/server` leaves Vitest's own hooks. */
const VITEST_HOOKS = Symbol.for('@offscreen/config/case-end');

/**
 * Runs `check` when the current case ends, or at the top of a file when the file does (CFG-21).
 * Compiled code cannot import Vitest, so its hooks come from the setup file.
 * @public Stubs of other packages use it.
 */
export function atCaseEnd(check) {
  if (process.env.VITEST === undefined) {
    after(() => check());
    return;
  }
  const register = globalThis[VITEST_HOOKS];
  if (register === undefined)
    throw new Error(
      'atCaseEnd: Vitest runs without the configuration @offscreen/config/vitest/server, so this check would never run',
    );
  register(check);
}
