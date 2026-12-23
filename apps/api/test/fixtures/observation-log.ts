import { createLogger, type Logger } from '@offscreen/observability';
import { z } from 'zod';

const record = z.record(z.string(), z.unknown());

/** The API's real logger, writing its records into an array. */
export function capturedLog(): {
  lines: Record<string, unknown>[];
  logger: Logger;
} {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    {
      write: (line: string) => {
        lines.push(record.parse(JSON.parse(line)));
      },
    },
  );
  return { lines, logger };
}
