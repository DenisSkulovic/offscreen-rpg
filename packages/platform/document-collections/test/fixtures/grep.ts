import type { Db, Tx } from '@offscreen/db';
import { createDocumentCollectionServices as createBuiltServices } from '@offscreen/document-collections';
import type { BoundedMatcher } from '@offscreen/document-collections';
import type { EditionRef, GrepEditionResult } from '../../src/index.js';
import type { GrepEditionOptions } from '../../src/reading/grep/grep-options.mapper.js';
import type { LineBounds } from '../../src/lines/lines.rules.js';

// Grep starts a thread from the emitted worker file, which only the built package has.
const { grep } = createBuiltServices();

/** The time the production consumer gives one grep (README "Bounds"). */
const DEADLINE_MS = 5000;

/**
 * Greps an edition that exists as its production caller does: `authorize` first in a repeatable-read
 * transaction of its own, one deadline, and one matching thread, opened on first use and closed after.
 */
export async function runGrep(
  db: Db,
  ref: EditionRef,
  options: Partial<GrepEditionOptions> & { readonly pattern: string },
  authorize: (tx: Tx) => Promise<void> = () => Promise.resolve(),
): Promise<GrepEditionResult> {
  const deadlineAt = performance.now() + DEADLINE_MS;
  let opened: Promise<BoundedMatcher> | undefined;
  const open = () =>
    (opened ??= grep.boundedMatch({
      source: options.pattern,
      flags: 'g',
      deadlineAt,
      signal: undefined,
    }));
  const matcher = {
    matchBody: async (text: string, bounds?: LineBounds) =>
      await (await open()).matchBody(text, bounds),
  };
  try {
    const outcome = await db.transaction(
      async (tx) => {
        await authorize(tx);
        return await grep.grepEdition(tx, ref, {
          path: '',
          caseSensitive: true,
          ...options,
          deadlineAt,
          matcher,
        });
      },
      { isolationLevel: 'repeatable read' },
    );
    if (outcome.kind !== 'ok') {
      throw new Error(`grep outcome ${outcome.kind}`);
    }
    return outcome;
  } finally {
    await (await opened?.catch(() => undefined))?.close();
  }
}
