import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  DocumentStorageError,
  LocalDocumentStore,
  canonicalDocumentSchema,
  documentManifestSchema,
  canonicalSourcePassageSchema,
  canonicalStructuredDocumentSchema,
} from '../../dist/index.js';

function fixture() {
  const campaignId = randomUUID();
  const operationId = randomUUID();
  const document = canonicalDocumentSchema.parse({
    format: 'offscreen.document.v1',
    envelope: {
      documentId: randomUUID(),
      kind: 'lore',
      schemaVersion: 1,
      revision: 1,
      authority: 'canon',
      visibility: 'player-known',
      sources: [],
    },
    title: 'The harbor bell',
    body: 'The bell is cracked but still rings.',
  });
  return { campaignId, operationId, document };
}

test('immutable objects deduplicate by canonical content and export readable Markdown', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-documents-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const store = new LocalDocumentStore(root);
  const { campaignId, operationId, document } = fixture();
  const objectHash = await store.putDocument(document);
  assert.equal(await store.putDocument(document), objectHash);
  const manifest = documentManifestSchema.parse({
    format: 'offscreen.manifest.v1',
    campaignId,
    revision: 1,
    previousRootHash: null,
    authorOperationId: operationId,
    entries: [
      {
        documentId: document.envelope.documentId,
        revision: 1,
        path: 'world/harbor-bell.md',
        objectHash,
        kind: 'lore',
        authority: 'canon',
        visibility: 'player-known',
      },
    ],
  });
  const rootHash = await store.putManifest(manifest);
  assert.deepEqual(await store.readManifest(rootHash), manifest);
  const destination = join(root, 'export');
  await store.exportPublishedRoot(rootHash, destination);
  const markdown = await readFile(
    join(destination, 'world', 'harbor-bell.md'),
    'utf8',
  );
  assert.match(markdown, /documentId:/);
  assert.match(markdown, /# The harbor bell/);
  assert.match(markdown, /The bell is cracked/);
});

test('structured state documents preserve validated data and export exact JSON', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-state-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const store = new LocalDocumentStore(root);
  const campaignId = randomUUID();
  const operationId = randomUUID();
  const documentId = randomUUID();
  const document = canonicalStructuredDocumentSchema.parse({
    format: 'offscreen.structured-document.v1',
    envelope: {
      documentId,
      kind: 'campaign-state',
      schemaVersion: 1,
      revision: 1,
      authority: 'canon',
      visibility: 'storyteller-private',
      sources: [],
    },
    schemaId: 'campaign-state.v1',
    data: { version: 1, gameSecond: 17, inventory: ['brass-key'] },
  });
  const objectHash = await store.putStructuredDocument(document);
  assert.deepEqual(await store.readStructuredDocument(objectHash), document);
  const manifest = documentManifestSchema.parse({
    format: 'offscreen.manifest.v1',
    campaignId,
    revision: 1,
    previousRootHash: null,
    authorOperationId: operationId,
    entries: [
      {
        documentId,
        revision: 1,
        path: 'state/current.json',
        objectHash,
        kind: 'campaign-state',
        authority: 'canon',
        visibility: 'storyteller-private',
      },
    ],
  });
  const rootHash = await store.putManifest(manifest);
  const destination = join(root, 'state-export');
  await store.exportPublishedRoot(rootHash, destination);
  const exported = JSON.parse(
    await readFile(join(destination, 'state', 'current.json'), 'utf8'),
  );
  assert.deepEqual(exported.data, document.data);
  assert.equal(exported.envelope.documentId, documentId);
});

test('hash verification rejects changed stored bytes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-documents-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const store = new LocalDocumentStore(root);
  const { document } = fixture();
  const hash = await store.putDocument(document);
  const path = join(
    root,
    'objects',
    'sha256',
    hash.slice(0, 2),
    `${hash}.json`,
  );
  await writeFile(path, '{}\n');
  await assert.rejects(
    store.readDocument(hash),
    (error) =>
      error instanceof DocumentStorageError && error.code === 'corrupt',
  );
});

test('a source passage stores one exact typed value and derives Markdown on export', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-passages-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const store = new LocalDocumentStore(root);
  const campaignId = randomUUID();
  const operationId = randomUUID();
  const passageId = randomUUID();
  const content = {
    version: 1,
    title: 'Night shift',
    paragraphs: [
      'The warehouse doors close as the lamps are lit.',
      'A clerk slides the night ledger across the desk.',
    ],
  };
  const passage = canonicalSourcePassageSchema.parse({
    format: 'offscreen.source-passage.v1',
    envelope: {
      documentId: passageId,
      kind: 'source-passage',
      schemaVersion: 1,
      revision: 1,
      authority: 'source',
      visibility: 'player-known',
      sources: [],
      coverage: { fromSequence: 1, throughSequence: 1 },
    },
    content,
  });
  const objectHash = await store.putSourcePassage(passage);
  assert.deepEqual(
    (await store.readSourcePassage(objectHash)).content,
    content,
  );
  const manifest = documentManifestSchema.parse({
    format: 'offscreen.manifest.v1',
    campaignId,
    revision: 1,
    previousRootHash: null,
    authorOperationId: operationId,
    entries: [
      {
        documentId: passageId,
        revision: 1,
        path: `sources/passages/passage-00000001-${passageId}.md`,
        objectHash,
        kind: 'source-passage',
        authority: 'source',
        visibility: 'player-known',
      },
    ],
  });
  const rootHash = await store.putManifest(manifest);
  const destination = join(root, 'passage-export');
  await store.exportPublishedRoot(rootHash, destination);
  const markdown = await readFile(
    join(
      destination,
      'sources',
      'passages',
      `passage-00000001-${passageId}.md`,
    ),
    'utf8',
  );
  assert.match(markdown, /# Night shift/);
  assert.match(markdown, /The warehouse doors close/);
  assert.match(markdown, /A clerk slides the night ledger/);
});
