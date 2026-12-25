// The statements the requirement sets declare. Part of check-trace.ts.
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

import type { Finding } from './check-trace-sections.ts';

export const STATEMENT = /^\s*- \*\*([A-Z]{2,5}-\d+)\*\*/;
const METHOD = /\((inspection|analysis|demonstration)\)/;

export type Statement = Readonly<{
  /** The folder of the set that declares it. */
  unit: string;
  notBuilt: boolean;
  /** Whether it is verified by another method than a test. */
  method: boolean;
}>;

/** The statement's first line and the indented lines that continue it. */
export function textAt(lines: readonly string[], at: number): string[] {
  let end = at + 1;
  while (/^\s+\S/.test(lines[end] ?? '') && !STATEMENT.test(lines[end] ?? '')) {
    end += 1;
  }
  return lines.slice(at, end);
}

/** Every statement by its ID, and a finding for each ID that is declared again. */
export function readStatements({
  root,
  setFiles,
}: Readonly<{ root: string; setFiles: readonly string[] }>) {
  const statements = new Map<string, Statement>();
  const twice: Finding[] = [];
  for (const file of setFiles) {
    const unit = relative(root, dirname(file)) || '.';
    const lines = readFileSync(file, 'utf8').split('\n');
    for (const [at, line] of lines.entries()) {
      const id = STATEMENT.exec(line)?.[1];
      if (id === undefined) {
        continue;
      }
      if (statements.has(id)) {
        twice.push({ unit, text: `${id} is declared twice` });
      }
      const text = textAt(lines, at).join(' ');
      statements.set(id, {
        unit,
        notBuilt: /\(not built\b/.test(text),
        method: METHOD.test(text),
      });
    }
  }
  return { statements, twice };
}
