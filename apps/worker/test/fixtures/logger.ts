// The real logger, writing into memory.
import assert from 'node:assert/strict';
import { createLogger, type Logger } from '@offscreen/observability';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Each line the logger wrote, read back as a record. */
export const recordsOf = (
  lines: readonly string[],
): Readonly<Record<string, unknown>>[] =>
  lines.map((line): Record<string, unknown> => {
    const record: unknown = JSON.parse(line);
    assert.ok(isRecord(record));
    return record;
  });

export function recordingLogger(): {
  logger: Logger;
  lines: string[];
  records: () => Readonly<Record<string, unknown>>[];
} {
  const lines: string[] = [];
  const logger = createLogger(
    { serviceName: 'game-worker' },
    {
      write: (line: string) => {
        lines.push(line);
      },
    },
  );
  return { logger, lines, records: () => recordsOf(lines) };
}
