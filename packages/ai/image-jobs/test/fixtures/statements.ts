// What the specifications of image jobs read of a scripted database, the log and Usage's refusals.
import { vi } from 'vitest';
import type { Statement } from '@offscreen/db/testing';
import type { RefusalCode } from '@offscreen/usage/composition';

/** Silences and records what the package logs at one level. */
export function captureLog(level: 'error' | 'warn') {
  const log = vi.spyOn(console, level).mockImplementation(() => undefined);
  return {
    lines: () => log.mock.calls.map((call) => String(call[0])),
    restore: () => {
      log.mockRestore();
    },
  };
}

/** The columns an update statement sets, by name. */
export function setOf(
  statement: Statement | undefined,
): Record<string, unknown> {
  const set = /^update "[a-z_]+" set (.*?)(?: where | returning |$)/su.exec(
    statement?.text ?? '',
  )?.[1];
  return Object.fromEntries(
    [...(set ?? '').matchAll(/"([a-z_]+)" = \$(\d+)/gu)].map(
      ([, name, n]): [string, unknown] => {
        const value: unknown = statement?.values[Number(n) - 1];
        return [name ?? '', value];
      },
    ),
  );
}

/** A refusal by Usage. */
export const refusal = (code: RefusalCode) =>
  ({ kind: 'refused', code }) as const;
