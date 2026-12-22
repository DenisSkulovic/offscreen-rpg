import type { TestContext } from 'node:test';

/** Replaces the content of files under `root`, by relative path, for the reads of one test. */
export declare function editFiles(
  t: TestContext,
  root: string,
  edits: Readonly<Record<string, string | Uint8Array>>,
): void;
