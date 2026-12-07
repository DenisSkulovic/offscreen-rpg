// WVW-09: bound `write_file` must create missing files (Mastra read-before-write stat path).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Workspace } from '@mastra/core/workspace';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import {
  MASTRA_TOOL_VERSION,
  WORKSPACE_TOOLS_CONFIG,
  workspaceToolBindings,
} from '@offscreen/agents/composition';
import { readDocument, type Tx } from '@offscreen/document-collections';
import { createFence } from '../../src/attempts/fence.js';
import type { Invocation } from '../../src/effects/effects.js';
import { createReadFence } from '../../src/effects/read-fence.js';
import { ReadObservationTracker } from '../../src/working/read-observations.js';
import { workingFilesystem } from '../../src/working/filesystem.js';
import { splitMountPath } from '../../src/working/move.js';
import {
  effectiveDocuments,
  toWorkingPath,
  type WorkingArea,
} from '../../src/working/views.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  identityOf,
  openWorking,
  type WorkingHarness,
} from '../fixtures/rows.js';

let fx: StoryPlayFixture;

before(async () => {
  fx = await provision();
});
after(async () => {
  await fx?.cleanup();
});

const FILE_POLICY = {
  write_file: { maxInputBytes: 64 * 1024 },
} as const;

const noopInvocation = (): Invocation => ({
  effectKey: 'composition',
  intentSha256: '0'.repeat(64),
  toolName: 'composition',
  toolVersion: MASTRA_TOOL_VERSION,
  observe: () => undefined,
});

function mountFs(
  h: WorkingHarness,
  area: WorkingArea,
  invocation: Invocation,
): WorkspaceFilesystem {
  const id = identityOf(h);
  const byDigest = new Map(
    [...h.base.documents.values()].map((d) => [d.digest, d.documentId]),
  );
  const readBase = async (tx: Tx, digest: string): Promise<string> => {
    const documentId = byDigest.get(digest);
    if (documentId === undefined) throw new Error(`no base document ${digest}`);
    const r = await readDocument(tx, h.owner, {
      ref: { collectionId: h.base.collectionId, edition: h.base.edition },
      documentId,
    });
    if (r.kind !== 'ok') throw new Error(`base read: ${r.kind}`);
    return r.text;
  };
  return workingFilesystem({
    db: h.fx.runtime,
    storyId: h.storyId,
    setId: h.setId,
    area,
    fence: createFence(id),
    readFence: createReadFence(id),
    invocation,
    readBase,
  });
}

/** Real scratch and candidate mounts bound like `composeWriter` (per-call workspace). */
async function boundWriteFile(h: WorkingHarness) {
  const trackerRef: { current?: ReadObservationTracker } = {};
  const readFence = createReadFence(identityOf(h));
  const tracked = (invocation: Invocation): Invocation => ({
    ...invocation,
    observe: (o) => {
      trackerRef.current?.observe(o);
      invocation.observe(o);
    },
  });
  const filesystemFor = (area: WorkingArea, invocation: Invocation) =>
    mountFs(h, area, tracked(invocation));
  const workspaceFor = (invocation: Invocation): Workspace =>
    new Workspace({
      mounts: {
        '/story': filesystemFor('candidate', invocation),
        '/scratch': filesystemFor('scratch', invocation),
      },
      tools: WORKSPACE_TOOLS_CONFIG,
    }) as unknown as Workspace;
  const base = workspaceFor(noopInvocation());
  const tracker = new ReadObservationTracker({
    resolve: async (path) => {
      const mount = splitMountPath(path);
      const rest =
        mount === undefined ? undefined : toWorkingPath(mount.rest);
      if (mount === undefined || rest === undefined || rest === '')
        return undefined;
      const docs = await h.fx.runtime.transaction(async (tx) => {
        await readFence(tx);
        return effectiveDocuments(tx, h.setId, mount.area, { path: rest });
      });
      const doc = docs[0];
      return doc === undefined
        ? undefined
        : {
            scope: `working:${mount.area}`,
            documentId: doc.documentId,
            revision: doc.revision,
          };
    },
    filesystemScope: (base.filesystem as { provider: string }).provider,
  });
  trackerRef.current = tracker;
  const bindings = await workspaceToolBindings(base, {
    readTracker: tracker,
    tools: FILE_POLICY,
    resolveWorkspace: (call) =>
      workspaceFor({
        effectKey: call.effectKey,
        intentSha256: call.intentSha256,
        toolName: call.toolName,
        toolVersion: MASTRA_TOOL_VERSION,
        observe: (o) => {
          if (o.kind === 'known-applied')
            call.observe({ kind: 'known-applied', receiptRef: call.effectKey });
          else if (o.kind === 'known-no-effect')
            call.observe({ kind: 'known-no-effect' });
          else trackerRef.current?.observe(o);
        },
      }),
  });
  const write = bindings.find((b) => b.name === 'write_file');
  if (write === undefined) throw new Error('write_file binding missing');
  return write;
}

test('bound write_file creates a new scratch file when the mount is empty', async () => {
  const h = await openWorking(fx, { base: {} });
  const write = await boundWriteFile(h);
  const content = 'Maybe the flood comes early.\n';
  const result = await write.invoke(
    { path: '/scratch/idea.md', content },
    { effectKey: 'create-scratch', signal: AbortSignal.timeout(15_000) },
  );
  assert.equal(result.outcome.kind, 'ok', JSON.stringify(result.outcome));
  assert.equal(result.disposition.kind, 'known-applied');
  assert.equal(await h.mount('scratch').fs.readFile('/idea.md'), content);
});

test('bound write_file creates a nested story path on an empty mount', async () => {
  const h = await openWorking(fx, { base: {} });
  const write = await boundWriteFile(h);
  const content = 'Ada, the ferrywoman.\n';
  const result = await write.invoke(
    { path: '/story/characters/a.md', content },
    { effectKey: 'create-story', signal: AbortSignal.timeout(15_000) },
  );
  assert.equal(result.outcome.kind, 'ok', JSON.stringify(result.outcome));
  assert.equal(result.disposition.kind, 'known-applied');
  assert.equal(
    await h.mount('candidate').fs.readFile('/characters/a.md'),
    content,
  );
});

test('bound write_file without a prior read is read-required for an existing file', async () => {
  const h = await openWorking(fx, { base: {} });
  const seeded = 'Original ferry log.\n';
  await h.mount('candidate').fs.writeFile('/ledger/entry.md', seeded);
  const write = await boundWriteFile(h);
  const result = await write.invoke(
    { path: '/story/ledger/entry.md', content: 'Replaced without reading.\n' },
    { effectKey: 'write-without-read', signal: AbortSignal.timeout(15_000) },
  );
  assert.deepEqual(result.outcome, { kind: 'recoverable', code: 'read-required' });
  assert.equal(result.disposition.kind, 'known-no-effect');
  assert.equal(await h.mount('candidate').fs.readFile('/ledger/entry.md'), seeded);
});