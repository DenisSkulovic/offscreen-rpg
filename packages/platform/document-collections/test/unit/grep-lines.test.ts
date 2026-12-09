import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  LocalFilesystem,
  WORKSPACE_TOOLS,
  Workspace,
  createWorkspaceTools,
} from '@mastra/core/workspace';
import { extractLines } from '../../src/search/lines.js';

const CORPUS = [
  '﻿foo 🚀 foo\r\nbar foo\n\nfoo$\n🚀 end foo\r\n  indented\nlast foo',
  'foo',
  '',
  'x\n\n\nfoo\n',
];
const PATTERNS = ['foo', '^foo', 'foo$', 'o+', '^$', '🚀', '^\\s*in', 'FOO'];

interface Seen {
  matches: Map<number, { column: number; text: string }>;
  context: Map<number, string>;
}

/** Run Mastra's real grep tool on the local filesystem and parse its output. */
async function mastraGrep(
  body: string,
  pattern: string,
  caseSensitive: boolean,
  contextLines: number,
): Promise<Seen> {
  const dir = await mkdtemp(path.join(tmpdir(), 'grep-lines-'));
  try {
    await writeFile(path.join(dir, 'a.txt'), body);
    const workspace = new Workspace({
      filesystem: new LocalFilesystem({ basePath: dir }),
    });
    const tools = await createWorkspaceTools(workspace);
    const grep = tools[WORKSPACE_TOOLS.FILESYSTEM.GREP];
    assert(grep?.execute);
    const out = (await grep.execute(
      { pattern, contextLines, caseSensitive },
      { workspace },
    )) as string;
    const seen: Seen = { matches: new Map(), context: new Map() };
    for (const row of out.split('\n').slice(2)) {
      const m = /^\.\/a\.txt:(\d+):(\d+): (.*)$/s.exec(row);
      const c = /^\.\/a\.txt:(\d+)- (.*)$/s.exec(row);
      if (m) {
        seen.matches.set(Number(m[1]), {
          column: Number(m[2]) - 1,
          text: m[3] as string,
        });
      } else if (c) {
        seen.context.set(Number(c[1]), c[2] as string);
      }
    }
    return seen;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

for (const [b, body] of CORPUS.entries()) {
  for (const pattern of PATTERNS) {
    for (const [caseSensitive, contextLines] of [
      [true, 0],
      [false, 2],
    ] as const) {
      test(`matches Mastra grep: body ${b}, /${pattern}/, ci=${!caseSensitive}, ctx=${contextLines}`, async () => {
        const expected = await mastraGrep(
          body,
          pattern,
          caseSensitive,
          contextLines,
        );
        const { matches, truncatedBy } = extractLines(
          body,
          new RegExp(pattern, caseSensitive ? 'g' : 'gi'),
          { contextLines },
        );
        assert.equal(truncatedBy, undefined);
        assert.deepEqual(
          new Map(
            matches.map((m) => [m.line, { column: m.column, text: m.text }]),
          ),
          expected.matches,
        );
        // Context rows Mastra prints are the neighbours that are not matches themselves.
        const context = new Map<number, string>();
        for (const m of matches) {
          const first = m.line - (m.before?.length ?? 0);
          (m.before ?? []).forEach((t, i) => context.set(first + i, t));
          (m.after ?? []).forEach((t, i) => context.set(m.line + 1 + i, t));
        }
        for (const line of matches.map((m) => m.line)) {
          context.delete(line);
        }
        assert.deepEqual(context, expected.context);
      });
    }
  }
}

test('column is a UTF-16 index and keeps the BOM and CR', () => {
  const { matches } = extractLines('﻿🚀 x\r\nfoo\r', /x|foo/g);
  assert.deepEqual(matches, [
    { line: 1, column: 4, text: '﻿🚀 x\r' },
    { line: 2, column: 0, text: 'foo\r' },
  ]);
});

test('one match per line, even with several occurrences', () => {
  assert.equal(extractLines('a a a\na', /a/g).matches.length, 2);
});

test('bounds report the bound that cut a further matching line', () => {
  const body = 'a\na\na';
  assert.deepEqual(
    extractLines(body, /a/g, { maxCountPerFile: 2 }).truncatedBy,
    'maxCountPerFile',
  );
  assert.deepEqual(
    extractLines(body, /a/g, { maxTotalMatches: 1 }).truncatedBy,
    'maxTotalMatches',
  );
  assert.deepEqual(
    extractLines(body, /a/g, { maxCountPerFile: 3 }).truncatedBy,
    undefined,
  );
  assert.equal(
    extractLines(body, /a/g, { maxTotalMatches: 0 }).matches.length,
    0,
  );
});
