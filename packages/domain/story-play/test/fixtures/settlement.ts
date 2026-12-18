import type { Tx } from '@offscreen/db';
import { fenceOf } from './fences.js';
import { AuthorityDenied } from '@offscreen/stories';
import { scriptedDatabase } from '@offscreen/db/testing';

/** A database double that keeps the statements of the effect transactions. */
export function settlementDouble(
  over: {
    /** Authority is gone: always, or from the moment the predicate says so. */
    denied?: boolean | (() => boolean);
    commit?: Error;
    /** The rows a query of the effect transaction returns, by its text. */
    rows?: (query: string) => Record<string, unknown>[];
    /** The row the effect key already holds. */
    held?: {
      tool_name?: string;
      input_digest?: string;
      status: string;
      receipt_ref?: string;
    };
  } = {},
) {
  const { db, statements } = scriptedDatabase((statement) => {
    if (statement.text === 'commit') {
      return over.commit ?? [];
    }
    if (/^(begin|rollback)/.test(statement.text)) {
      return [];
    }
    if (
      over.held !== undefined &&
      statement.text.includes('select tool_name')
    ) {
      return [
        {
          tool_name: 'grep',
          input_digest: 'i',
          receipt_ref: null,
          ...over.held,
        },
      ];
    }
    return over.rows?.(statement.text) ?? [];
  });
  const effect = {
    db,
    storyId: 's',
    fence: (tx: Tx) => {
      const denied =
        typeof over.denied === 'function' ? over.denied() : over.denied;
      return fenceOf(denied === true ? new AuthorityDenied() : undefined)(tx);
    },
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
      statements
        .filter((s) => s.text.includes('insert into story_play_tool_effect'))
        .map((s) => `${s.text} ${JSON.stringify(s.values)}`),
    contentRows: () =>
      statements.filter((s) =>
        s.text.startsWith('insert into "story_play_content"'),
      ).length,
    transactions: () => statements.filter((s) => s.text === 'begin').length,
  };
}
