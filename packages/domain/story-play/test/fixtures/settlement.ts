import type { Db } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';

/** A database double that keeps the statements of the effect transactions. */
export function settlementDouble(
  over: {
    denied?: boolean;
    commit?: Error;
    /** The rows a query of the effect transaction returns, by its text. */
    rows?: (query: string) => unknown[];
  } = {},
) {
  const statements: string[] = [];
  let contentRows = 0;
  let transactions = 0;
  const tx = {
    execute: (query: unknown) => {
      const text = JSON.stringify(query);
      statements.push(text);
      return Promise.resolve({ rows: over.rows?.(text) ?? [] });
    },
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: async () => {
          contentRows += 1;
        },
      }),
    }),
  };
  const effect = {
    db: {
      transaction: async (run: (t: unknown) => Promise<unknown>) => {
        transactions += 1;
        await run(tx);
        if (over.commit !== undefined) throw over.commit;
      },
    } as unknown as Db,
    storyId: 's',
    fence: (async () => {
      if (over.denied === true) throw new AuthorityDenied();
      return { attemptId: 'a' };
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
