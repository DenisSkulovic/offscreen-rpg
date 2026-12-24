// Shared helpers of the WVW-02 native suite (RET-Q1..Q3). They sit on the WVW-01 fixture
// (`postgres.ts`); nothing here builds another test platform.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  LocalFilesystem,
  WORKSPACE_TOOLS,
  Workspace,
  createWorkspaceTools,
} from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import {
  createDocumentCollectionServices as createBuiltServices,
  type BoundedMatcher,
} from '@offscreen/document-collections';
import {
  type EditionRef,
  type EditResult,
  type GrepEditionResult,
  createDocumentCollectionServices,
} from '../../src/index.js';

import { must } from './must.js';
import { type GrepEditionOptions } from '../../src/reading/grep/grep-options.mapper.js';
import { type LineBounds } from '../../src/lines/lines.rules.js';

// Grep starts a thread from the emitted worker file, which only the built package has.
const { grep } = createBuiltServices();

export const alice = { userId: 'alice' };

export async function newCollection(db: Db, title = 'Story'): Promise<string> {
  const result = await createDocumentCollectionServices().collections.create(
    db,
    alice,
    {
      operationId: randomUUID(),
      title,
    },
  );
  assert.equal(result.kind, 'created');
  return result.collectionId;
}

export const create = (
  docPath: string,
  body: string,
  extra: { title?: string; labels?: string[] } = {},
) => ({
  kind: 'create' as const,
  path: docPath,
  title: extra.title ?? docPath,
  mediaType: 'text/markdown',
  body,
  ...(extra.labels === undefined ? {} : { labels: extra.labels }),
});

export interface Committed {
  readonly edition: number;
  readonly changed: readonly {
    documentId: string;
    versionId: string;
    path: string;
  }[];
  readonly removed: readonly string[];
}

export function committed(result: EditResult): Committed {
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  return result;
}

/** The collection's current edition, as `alice` reads it; the base of the next batch. */
export async function headEdition(
  db: Db,
  collectionId: string,
): Promise<number> {
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      collectionId,
    );
  assert.equal(head.kind, 'ok', JSON.stringify(head));
  return head.edition;
}

export async function commit(
  db: Db,
  collectionId: string,
  changes: unknown[],
): Promise<Committed> {
  return committed(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      collectionId,
      operationId: randomUUID(),
      baseEdition: await headEdition(db, collectionId),
      changes,
    }),
  );
}

/** Commits `docs` in batches of at most `size` documents (batch bound is 256 and 8 MiB). */
export async function commitMany(
  db: Db,
  collectionId: string,
  docs: readonly { path: string; body: string }[],
  size = 200,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (let i = 0; i < docs.length; i += size) {
    const result = await commit(
      db,
      collectionId,
      docs.slice(i, i + size).map((d) => create(d.path, d.body)),
    );
    for (const c of result.changed) {
      ids.set(c.path, c.documentId);
    }
  }
  return ids;
}

export const refOf = (collectionId: string, edition: number): EditionRef => ({
  collectionId,
  edition,
});

/** C-collation order of two paths (UTF-8 byte order). */
export const byPathC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

/** `authorize` that counts its calls (the unit tests prove that it runs first). */
export function authorizeProbe() {
  const probe = {
    calls: 0,
    authorize: () => {
      probe.calls += 1;
      return Promise.resolve();
    },
  };
  return probe;
}

export const refusingAuthorize = (): Promise<void> =>
  Promise.reject(new Error('not authorized'));

/** The aggregate grep deadline Story Play applies (README "Bounds"). */
export const GREP_DEADLINE_MS = 5000;

/**
 * grepEdition as its production caller runs it: its own REPEATABLE READ transaction with
 * `authorize` first, one operation deadline and one bounded worker matcher (opened on first
 * use and closed after).
 */
type GrepRunOptions = Omit<GrepEditionOptions, 'deadlineAt' | 'matcher'> & {
  readonly deadlineAt?: number;
};

/** Greps an edition that exists; a `not-available` outcome fails the test. */
export async function runGrep(
  db: Db,
  ref: EditionRef,
  options: GrepRunOptions,
  authorize?: (tx: Tx) => Promise<void>,
): Promise<GrepEditionResult> {
  const outcome = await grepOutcome(db, ref, options, authorize);
  if (outcome.kind !== 'ok') {
    throw new Error(`grep outcome ${outcome.kind}`);
  }
  return outcome;
}

/** The whole grep outcome, `not-available` included. */
export async function grepOutcome(
  db: Db,
  ref: EditionRef,
  options: GrepRunOptions,
  authorize: (tx: Tx) => Promise<void> = () => Promise.resolve(),
): Promise<GrepEditionResult | { readonly kind: 'not-available' }> {
  const deadlineAt = options.deadlineAt ?? performance.now() + GREP_DEADLINE_MS;
  let opened: Promise<BoundedMatcher> | undefined;
  const matcher = {
    matchBody: async (text: string, bounds?: LineBounds) =>
      (
        await (opened ??= grep.boundedMatch({
          source: options.pattern,
          flags: options.caseSensitive ? 'g' : 'gi',
          deadlineAt,
          signal: options.signal,
        }))
      ).matchBody(text, bounds),
  };
  try {
    return await db.transaction(
      async (tx) => {
        await authorize(tx);
        return grep.grepEdition(tx, ref, {
          ...options,
          deadlineAt,
          matcher,
        });
      },
      { isolationLevel: 'repeatable read' },
    );
  } finally {
    await (await opened?.catch(() => undefined))?.close();
  }
}

// ---------------------------------------------------------------- Mastra local grep

export interface FileView {
  readonly matches: Map<number, { column: number; text: string }>;
  readonly context: Map<number, string>;
}
export type GrepView = Map<string, FileView>;

type GrepToolRunner = (
  input: Record<string, unknown>,
  context: { workspace: Workspace },
) => Promise<string>;

/** The real Mastra workspace grep tool as a typed runner (the tool registry is untyped). */
export async function mastraGrepTool(
  workspace: Workspace,
): Promise<GrepToolRunner> {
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

/** A temp directory of files and the real Mastra workspace grep tool over it. */
export async function mastraWorkspace(files: ReadonlyMap<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wvw02-grep-'));
  for (const [rel, body] of files) {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), body);
  }
  const workspace = new Workspace({
    filesystem: new LocalFilesystem({ basePath: dir }),
    // The tool otherwise truncates its output by tokens, which would hide differences.
    tools: {
      [WORKSPACE_TOOLS.FILESYSTEM.GREP]: { maxOutputTokens: 100_000_000 },
    },
  });
  const runTool = await mastraGrepTool(workspace);
  return {
    dir,
    async grep(input: {
      pattern: string;
      path?: string;
      caseSensitive: boolean;
      contextLines?: number;
      maxCount?: number | undefined;
    }): Promise<{ summary: string; view: GrepView }> {
      const out = await runTool(
        {
          pattern: input.pattern,
          caseSensitive: input.caseSensitive,
          contextLines: input.contextLines ?? 0,
          ...(input.path === undefined ? {} : { path: input.path }),
          ...(input.maxCount === undefined ? {} : { maxCount: input.maxCount }),
        },
        { workspace },
      );
      const rows = out.split('\n');
      const view: GrepView = new Map();
      const file = (p: string) => {
        let f = view.get(p);
        if (f === undefined) {
          f = { matches: new Map(), context: new Map() };
          view.set(p, f);
        }
        return f;
      };
      for (const row of rows.slice(2)) {
        const m = /^\.?\/?([^:\n]+):(\d+):(\d+): (.*)$/s.exec(row);
        const c = /^\.?\/?([^:\n]+):(\d+)- (.*)$/s.exec(row);
        if (m) {
          file(must(m[1]).replace(/^\.\//, '')).matches.set(Number(m[2]), {
            column: Number(m[3]) - 1,
            text: must(m[4]),
          });
        } else if (c) {
          file(must(c[1]).replace(/^\.\//, '')).context.set(
            Number(c[2]),
            must(c[3]),
          );
        }
      }
      return { summary: must(rows[0]), view };
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

/** A direct grep result in the same shape, keyed by logical path. */
export function grepView(
  results: readonly {
    path: string;
    matches: readonly {
      line: number;
      column: number;
      text: string;
      before?: string[] | undefined;
      after?: string[] | undefined;
    }[];
  }[],
): GrepView {
  const view: GrepView = new Map();
  for (const result of results) {
    const file: FileView = { matches: new Map(), context: new Map() };
    for (const m of result.matches) {
      file.matches.set(m.line, { column: m.column, text: m.text });
      (m.before ?? []).forEach((t, i) =>
        file.context.set(m.line - (m.before?.length ?? 0) + i, t),
      );
      (m.after ?? []).forEach((t, i) => file.context.set(m.line + 1 + i, t));
    }
    for (const line of file.matches.keys()) {
      file.context.delete(line);
    }
    view.set(result.path, file);
  }
  return view;
}

/** Order-insensitive deep comparison of two views (files, lines, columns, text, context). */
export function assertSameView(
  actual: GrepView,
  expected: GrepView,
  label: string,
) {
  assert.deepEqual(
    [...actual.keys()].sort(byPathC),
    [...expected.keys()].sort(byPathC),
    `${label}: files`,
  );
  for (const [file, want] of expected) {
    const got = must(actual.get(file), file);
    assert.deepEqual(
      [...got.matches].sort((a, b) => a[0] - b[0]),
      [...want.matches].sort((a, b) => a[0] - b[0]),
      `${label}: matches of ${file}`,
    );
    assert.deepEqual(
      [...got.context].sort((a, b) => a[0] - b[0]),
      [...want.context].sort((a, b) => a[0] - b[0]),
      `${label}: context of ${file}`,
    );
  }
}

// ---------------------------------------------------------------- generators and statistics

/** Deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function percentile(samples: readonly number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return Number.NaN;
  }
  return must(
    sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)],
  );
}

export const ms = (n: number) => Math.round(n * 100) / 100;
