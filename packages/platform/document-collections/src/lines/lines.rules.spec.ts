import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  createWorkspaceTools,
  Workspace,
  WORKSPACE_TOOLS,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { must } from '../../test/fixtures/must.js';
import { extractLines } from './lines.rules.js';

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

/** Mastra's view of a workspace that holds the one file `/a.txt`, in memory. */
function oneFile(body: string): WorkspaceFilesystem {
  const unused = () => Promise.reject(new Error('not used by grep'));
  const at = new Date(0);
  return {
    id: 'memory',
    name: 'memory',
    provider: 'memory',
    status: 'ready',
    readOnly: true,
    readFile: () => Promise.resolve(body),
    readdir: () => Promise.resolve([{ name: 'a.txt', type: 'file' }]),
    exists: () => Promise.resolve(true),
    stat: (path) =>
      Promise.resolve({
        name: path,
        path,
        type: path.endsWith('.txt') ? 'file' : 'directory',
        size: body.length,
        createdAt: at,
        modifiedAt: at,
      }),
    writeFile: unused,
    appendFile: unused,
    deleteFile: unused,
    copyFile: unused,
    moveFile: unused,
    mkdir: unused,
    rmdir: unused,
  };
}

type GrepToolRunner = (
  input: Record<string, unknown>,
  context: { workspace: Workspace },
) => Promise<string>;

/** The real Mastra workspace grep tool as a typed runner (the tool registry is untyped). */
async function mastraGrepTool(workspace: Workspace): Promise<GrepToolRunner> {
  const tools = await createWorkspaceTools(workspace);
  const tool: unknown = tools[WORKSPACE_TOOLS.FILESYSTEM.GREP];
  assert(typeof tool === 'object' && tool !== null);
  const execute: unknown = Reflect.get(tool, 'execute');
  assert(typeof execute === 'function');
  return async (input, context) => {
    // The Mastra tool contract is execute(input, context) => result; the registry does not type it.
    const out: unknown = await Reflect.apply(execute, tool, [input, context]);
    assert.ok(typeof out === 'string');
    return out;
  };
}

/** Run Mastra's real grep tool on one file and parse its output. */
async function mastraGrep(
  body: string,
  pattern: string,
  caseSensitive: boolean,
  contextLines: number,
): Promise<Seen> {
  const workspace = new Workspace({ filesystem: oneFile(body) });
  const grep = await mastraGrepTool(workspace);
  const out = await grep(
    { pattern, contextLines, caseSensitive },
    { workspace },
  );
  const seen: Seen = { matches: new Map(), context: new Map() };
  for (const row of out.split('\n').slice(2)) {
    const m = /^(?:\.\/)?a\.txt:(\d+):(\d+): (.*)$/s.exec(row);
    const c = /^(?:\.\/)?a\.txt:(\d+)- (.*)$/s.exec(row);
    if (m) {
      seen.matches.set(Number(m[1]), {
        column: Number(m[2]) - 1,
        text: must(m[3]),
      });
    } else if (c) {
      seen.context.set(Number(c[1]), must(c[2]));
    }
  }
  return seen;
}

for (const [b, body] of CORPUS.entries()) {
  for (const pattern of PATTERNS) {
    for (const [caseSensitive, contextLines] of [
      [true, 0],
      [false, 2],
    ] as const) {
      test(`DC-54 matches Mastra grep: body ${String(b)}, /${pattern}/, ci=${String(!caseSensitive)}, ctx=${String(contextLines)}`, async () => {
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

test('DC-54 column is a UTF-16 index and keeps the BOM and CR', () => {
  const { matches } = extractLines('﻿🚀 x\r\nfoo\r', /x|foo/g);
  assert.deepEqual(matches, [
    { line: 1, column: 4, text: '﻿🚀 x\r' },
    { line: 2, column: 0, text: 'foo\r' },
  ]);
});

test('DC-54 one match per line, even with several occurrences', () => {
  assert.equal(extractLines('a a a\na', /a/g).matches.length, 2);
});

test('DC-54 bounds report the bound that cut a further matching line', () => {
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
