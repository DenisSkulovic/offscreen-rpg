// A writer of operation records on a fixed machine, which keeps what it writes in memory.
import { z } from 'zod';

import type { OperationWriterOptions } from '../operation-event.ts';

const recordSchema = z.looseObject({
  operation: z.looseObject({ event: z.string(), operationId: z.string() }),
});

export function recordingOptions() {
  const written: string[] = [];
  let wall = Date.parse('2023-11-14T22:13:20.000Z');
  let monotonic = 42_000_000_000n;
  const options: OperationWriterOptions = {
    disabled: false,
    stateRoot: '/monitor',
    repoRoot: '/home/operator/projects/offscreen-rpg-inf46',
    installationId: 'install-test',
    bootId: 'boot-abc',
    process: { pid: 4242, starttimeTicks: '999' },
    readGitHead: () => 'abc1234|HEAD -> change/inf46-resource-correlation\n',
    wallMs: () => (wall += 1000),
    monotonicNs: () => (monotonic += 5n),
    stateExists: () => true,
    append: (_path, text) => {
      written.push(text);
    },
  };
  return {
    options,
    records: () => written.map((text) => recordSchema.parse(JSON.parse(text))),
  };
}
