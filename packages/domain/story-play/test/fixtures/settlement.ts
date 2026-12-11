import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';

/** A database double that keeps the statements of the effect transactions. */
export function settlementDouble(
  over: {
    /** Authority is gone: always, or from the moment the predicate says so. */
    denied?: boolean | (() => boolean);
    commit?: Error;
    /** The rows a query of the effect transaction returns, by its text. */
    rows?: (query: string) => unknown[];
    /** The row the effect key already holds. */
    held?: {
      tool_name?: string;
      input_digest?: string;
      status: string;
      receipt_ref?: string;
    };
  } = {},
) {
  const statements: string[] = [];
  let contentRows = 0;
  let transactions = 0;
  const tx = {
    execute: (query: unknown) => {
      const text = JSON.stringify(query);
      statements.push(text);
      if (over.held !== undefined && text.includes('select tool_name')) {
        return Promise.resolve({
          rows: [
            {
              tool_name: 'grep',
              input_digest: 'i',
              receipt_ref: null,
              ...over.held,
            },
          ],
        });
      }
      return Promise.resolve({ rows: over.rows?.(text) ?? [] });
    },
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: () => {
          contentRows += 1;
          return Promise.resolve();
        },
      }),
    }),
  };
  const effect = {
    db: {
      transaction: async (run: (t: unknown) => Promise<unknown>) => {
        transactions += 1;
        const result = await run(tx);
        if (over.commit !== undefined) {
          throw over.commit;
        }
        return result;
      },
    } as unknown as Db,
    storyId: 's',
    fence: (() => {
      const denied =
        typeof over.denied === 'function' ? over.denied() : over.denied;
      if (denied === true) {
        return Promise.reject(new AuthorityDenied());
      }
      return Promise.resolve({ attemptId: 'a' });
    }) as never,
    invocation: {
      effectKey: 'k',
      intentSha256: 'i',
      toolName: 'grep',
      toolVersion: 'v',
      observe: () => undefined,
    },
    signal: new AbortController().signal,
  };
  return {
    effect,
    rows: () =>
      statements.filter((q) =>
        q.includes('insert into story_play_tool_effect'),
      ),
    contentRows: () => contentRows,
    transactions: () => transactions,
  };
}
