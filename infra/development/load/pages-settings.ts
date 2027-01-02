/** What one run of `pnpm dev:load:pages` is asked to do (DEV-95). */
export interface PageSettings {
  readonly pages: number;
  /** How long each scene is watched before its last change. */
  readonly seconds: number;
  /** Play what goes away and comes back instead (DEV-98). */
  readonly failures?: true;
}

/** The interval in which an open stream looks at its rights. */
export const CHECK_SECONDS = 15;

const DEFAULT_PAGES = '250';
const DEFAULT_SECONDS = '30';

export function readPageSettings(
  args: readonly string[],
  env: Record<string, string | undefined>,
): PageSettings {
  const seconds = readCount(
    env.LOAD_SECONDS ?? DEFAULT_SECONDS,
    'LOAD_SECONDS',
  );
  // Else the scene would hold a part of an interval of checks, and the figure for a page would lie.
  if (seconds % CHECK_SECONDS !== 0) {
    throw new Error(
      `dev: LOAD_SECONDS must be a multiple of ${String(CHECK_SECONDS)}`,
    );
  }
  if (args[1] !== undefined && args[1] !== 'failures') {
    throw new Error('dev: the second word can only be `failures`');
  }
  return {
    ...(args[1] && { failures: true as const }),
    pages: readCount(args[0] ?? DEFAULT_PAGES, 'the number of pages'),
    seconds,
  };
}

function readCount(given: string, name: string): number {
  if (!/^[1-9]\d*$/.test(given)) {
    throw new Error(`dev: ${name} must be a whole number of at least 1`);
  }
  return Number(given);
}
