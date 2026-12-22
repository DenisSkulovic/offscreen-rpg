import type { TestContext } from 'node:test';

/**
 * Replaces files under `root`, by relative path, for the reads of one test; `null` removes one.
 * @public Only tests of other packages use it.
 */
export declare function editFiles(
  t: TestContext,
  root: string,
  edits: Readonly<Record<string, string | Uint8Array | null>>,
): void;
