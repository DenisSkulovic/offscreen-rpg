/** What one run of `pnpm dev:load:pages` is asked to do (DEV-95). */
export interface PageSettings {
  readonly pages: number;
  /** How long each scene is watched before its last change. */
  readonly seconds: number;
}

const DEFAULT_PAGES = '250';
const DEFAULT_SECONDS = '30';

export function readPageSettings(
  args: readonly string[],
  env: Record<string, string | undefined>,
): PageSettings {
  return {
    pages: readCount(args[0] ?? DEFAULT_PAGES, 'the number of pages'),
    seconds: readCount(env.LOAD_SECONDS ?? DEFAULT_SECONDS, 'LOAD_SECONDS'),
  };
}

function readCount(given: string, name: string): number {
  if (!/^[1-9]\d*$/.test(given)) {
    throw new Error(`dev: ${name} must be a whole number of at least 1`);
  }
  return Number(given);
}
