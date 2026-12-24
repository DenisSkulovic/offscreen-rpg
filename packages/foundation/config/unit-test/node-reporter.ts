import { relative } from 'node:path';
import process from 'node:process';
import type { TestEvent } from 'node:test/reporters';

import { overLimit, type Measured } from './limit.ts';

/**
 * A `node --test` reporter that names the cases over the limit and fails the run for them.
 * @public node loads it by address.
 */
// eslint-disable-next-line import-x/no-default-export -- node loads a reporter from its default export
export default async function* unitTestLimit(
  events: AsyncIterable<TestEvent>,
): AsyncGenerator<string, void> {
  const measured: Measured[] = [];
  // Time spent in cases, per nesting level, of the file being reported; node reports file by file.
  let inCases: number[] = [];
  for await (const { type, data } of events) {
    if (type === 'test:pass' || type === 'test:fail') {
      const { name, nesting, details } = data;
      const file = relative(process.cwd(), data.file ?? '');
      const suite = details.type === 'suite';
      if (!suite) {
        measured.push({ file, name, ms: details.duration_ms });
      }
      const nested = inCases[nesting + 1] ?? 0;
      inCases[nesting + 1] = 0;
      inCases[nesting] =
        (inCases[nesting] ?? 0) + (suite ? nested : details.duration_ms);
    } else if (type === 'test:summary' && data.file) {
      // What is left of a file's run: its once-only hooks and timers its cases left running.
      measured.push({
        file: relative(process.cwd(), data.file),
        name: 'outside its cases',
        ms: data.duration_ms - (inCases[0] ?? 0),
      });
      inCases = [];
    }
  }
  const report = overLimit(measured);
  if (report) {
    process.exitCode = 1;
  }
  yield report;
}
