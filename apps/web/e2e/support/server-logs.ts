// The servers' logs in the folder of the running stack, by case.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOGS = ['api.log', 'worker.log', 'web.log'] as const;

export interface ServerLog {
  readonly name: (typeof LOGS)[number];
  readonly text: string;
}

/** Marks the logs' present end; the returned function reads what each server wrote after it. */
export function readServerLogs(folder: string): () => ServerLog[] {
  const read = (name: string): Buffer => {
    const path = join(folder, name);
    return existsSync(path) ? readFileSync(path) : Buffer.alloc(0);
  };
  const starts = LOGS.map((name) => ({ name, start: read(name).length }));
  return () =>
    starts
      .map(({ name, start }) => ({
        name,
        text: read(name).subarray(start).toString('utf8'),
      }))
      .filter(({ text }) => text !== '');
}
