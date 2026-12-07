// Flow helpers for the publication and archive native suites (WVW-08 T06b part 3). Stories reach
// sealed attempts through the real admission (`admitInTransaction`) and seal (`sealProposal`)
// paths; the working set is opened over the story's own managed collection, which is what a
// publication requires. Raw SQL only for observations no source function writes yet and for
// corruption and fault setup.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  commitManagedEdition,
  prepareManagedEdition,
  readDocumentAt,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { PreparedPublication } from '../../src/publication/prepare.js';
import { preparePublication } from '../../src/publication/prepare.js';
import { publishGenerated } from '../../src/publication/generated.js';
import type { PublicationResult } from '../../src/publication/commit.js';
import { createFence, type FenceIdentity } from '../../src/attempts/fence.js';
import { discardChange } from '../../src/working/discard.js';
import { workingFilesystem } from '../../src/working/filesystem.js';
import { createReadFence } from '../../src/effects/read-fence.js';
import { recordEffect, type Invocation, type Observation } from '../../src/effects/effects.js';
import { sealProposal } from '../../src/writer/seal.js';
import type { WorkingArea } from '../../src/working/views.js';
import type { StoryPlayFixture } from './postgres.js';
import {
  admit,
  admitted,
  alice,
  key,
  launchCommand,
  newProfile,
  recordExecutor,
  sha256,
  storyInput,
  withMigrator,
  type Mount,
  type WorkingHarness,
} from './rows.js';
import {
  initProposal,
  openingProposal,
  sealContext,
  sealInvocation,
} from './seal.js';

export interface StoryRef {
  readonly storyId: string;
  readonly admissionId: string;
  readonly attemptId: string | null;
}

let effects = 0;

/** A launched initialization story (policy `hold`), optionally referencing collections. */
export async function launchHeld(
  fx: StoryPlayFixture,
  references: readonly { collectionId: string; edition: number }[] = [],
): Promise<StoryRef & { owner: { userId: string } }> {
  const pin = await newProfile(fx.runtime, alice.userId);
  const r = await admitted(
    fx.runtime,
    launchCommand(alice, pin, {
      openingPolicy: 'hold',
      story: { ...storyInput(pin), references },
    }),
  );
  return { ...r, owner: alice };
}

/** A working harness over the story's managed collection at its current edition. */
export async function openManaged(
  fx: StoryPlayFixture,
  story: StoryRef,
  options: { owner?: { userId: string } } = {},
): Promise<WorkingHarness> {
  const owner = options.owner ?? alice;
  const attemptId = story.attemptId;
  assert.ok(attemptId, 'an attempt is required');
  const facts = await withMigrator(fx, async (c) => {
    const root = (
      await c.query('select managed_collection_id as id from story where id = $1', [
        story.storyId,
      ])
    ).rows[0].id as string;
    const edition = (
      await c.query(
        'select max(edition)::int as e from collection_edition where collection_id = $1',
        [root],
      )
    ).rows[0].e as number;
    const docs = (
      await c.query(
        `select document_id, path, body_sha256 from collection_document_version
         where collection_id = $1 and from_edition <= $2 and (to_edition is null or to_edition > $2)`,
        [root, edition],
      )
    ).rows as { document_id: string; path: string; body_sha256: string }[];
    return { collectionId: root, edition, docs };
  });
  const documents = new Map<
    string,
    { documentId: string; digest: string; body: string }
  >();
  await fx.runtime.transaction(async (tx) => {
    for (const d of facts.docs) {
      const r = await readDocumentAt(tx, {
        ref: { collectionId: facts.collectionId, edition: facts.edition },
        documentId: d.document_id,
        authorize: async () => undefined,
      });
      assert.equal(r.kind, 'ok');
      if (r.kind !== 'ok') throw new Error('unreachable');
      documents.set(d.path, {
        documentId: d.document_id,
        digest: d.body_sha256,
        body: r.text,
      });
    }
  });
  const base = {
    collectionId: facts.collectionId,
    edition: facts.edition,
    documents,
  };
  const executorRef = `exec-${randomUUID()}`;
  await recordExecutor(fx, attemptId, executorRef);
  const setId = randomUUID();
  await withMigrator(fx, (c) =>
    c.query(
      'insert into working_set (id, attempt_id, collection_id, base_edition) values ($1, $2, $3, $4)',
      [setId, attemptId, base.collectionId, base.edition],
    ),
  );
  const byDigest = new Map(
    [...documents.values()].map((d) => [d.digest, d.documentId]),
  );
  const readBase = async (tx: Tx, digest: string): Promise<string> => {
    const documentId = byDigest.get(digest);
    if (documentId === undefined) throw new Error(`no base document ${digest}`);
    const r = await readDocumentAt(tx, {
      ref: { collectionId: base.collectionId, edition: base.edition },
      documentId,
      authorize: async () => undefined,
    });
    if (r.kind !== 'ok') throw new Error(`base read: ${r.kind}`);
    return r.text;
  };
  const identity: FenceIdentity = {
    storyId: story.storyId,
    userId: owner.userId,
    attemptId,
    executorRef,
  };
  const mountWith = (
    override: Partial<FenceIdentity>,
    area: WorkingArea = 'candidate',
    o: { effectKey?: string; intent?: string } = {},
  ): Mount => {
    const id = { ...identity, ...override };
    effects += 1;
    const effectKey = o.effectKey ?? `pub-effect-${effects}`;
    const observed: Observation[] = [];
    const invocation: Invocation = {
      effectKey,
      intentSha256: sha256(o.intent ?? `intent:${effectKey}`),
      toolName: 'write_file',
      toolVersion: '1',
      observe: (x) => observed.push(x),
    };
    const fence = createFence(id);
    return {
      invocation,
      observed,
      discard: (selection) =>
        discardChange(
          {
            db: fx.runtime,
            storyId: story.storyId,
            setId,
            area,
            fence,
            invocation,
          },
          selection,
        ),
      fs: workingFilesystem({
        db: fx.runtime,
        storyId: story.storyId,
        setId,
        area,
        fence,
        readFence: createReadFence(id),
        invocation,
        readBase,
      }),
    };
  };
  return {
    fx,
    storyId: story.storyId,
    admissionId: story.admissionId,
    attemptId,
    executorRef,
    setId,
    owner,
    base,
    mount: (area, o) => mountWith({}, area, o),
    mountWith,
  };
}

/** Writes each file into the candidate area. */
export async function writeAll(
  h: WorkingHarness,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [path, text] of Object.entries(files))
    await h.mount().fs.writeFile(path, text);
}

/** Seals an initialization proposal selecting every written file. */
export async function sealFoundation(
  h: WorkingHarness,
  files: Readonly<Record<string, string>>,
  extra: { privateRetain?: string[]; releaseDrafts?: string[] } = {},
): Promise<string> {
  await writeAll(h, files);
  const probe = sealInvocation();
  const r = await sealProposal(
    sealContext(h, 'initialization'),
    initProposal({
      changes: Object.keys(files).map((p) => ({ path: `/story/${p}` })),
      ...extra,
    }),
    probe.invocation,
  );
  return r.sealed;
}

/**
 * Seals an opening or continuation: `chapter` is the passage (a selected file), `files` the
 * other written candidates selected as supporting changes, `removed` base paths to remove.
 */
export async function sealPassage(
  h: WorkingHarness,
  purpose: 'opening' | 'continuation',
  o: {
    chapter?: { path: string; text: string } | { direct: string };
    files?: Readonly<Record<string, string>>;
    removed?: readonly string[];
    privateRetain?: string[];
    releaseDrafts?: string[];
    intentions?: { label: string; intent: string }[];
  } = {},
): Promise<string> {
  const files = o.files ?? {};
  await writeAll(h, files);
  let passage:
    | { kind: 'direct'; text: string }
    | { kind: 'selected-file'; path: string };
  const chapter = o.chapter ?? { path: 'chapter.md', text: 'The chapter text.' };
  if ('direct' in chapter) passage = { kind: 'direct', text: chapter.direct };
  else {
    await h.mount().fs.writeFile(chapter.path, chapter.text);
    passage = { kind: 'selected-file', path: `/story/${chapter.path}` };
  }
  const base = openingProposal(passage, {
    changes: [
      ...Object.keys(files).map((p) => ({ path: `/story/${p}` })),
      ...(o.removed ?? []).map((p) => ({ removed: `/story/${p}` })),
    ] as never,
    privateRetain: o.privateRetain ?? [],
    releaseDrafts: o.releaseDrafts ?? [],
    ...(o.intentions === undefined
      ? {}
      : { offeredIntentions: o.intentions as never }),
  });
  const probe = sealInvocation();
  const r = await sealProposal(sealContext(h, purpose), base, probe.invocation);
  return r.sealed;
}

export const prepareOf = (
  fx: StoryPlayFixture,
  h: Pick<WorkingHarness, 'attemptId' | 'owner'>,
): Promise<PreparedPublication> =>
  preparePublication(fx.runtime, {
    attemptId: h.attemptId,
    userId: h.owner.userId,
  });

/** One publication transaction (generated predicate), prepared outside it. */
export async function publish(
  fx: StoryPlayFixture,
  h: WorkingHarness,
  o: {
    prepared?: PreparedPublication;
    executorRef?: string;
    attemptId?: string;
  } = {},
): Promise<PublicationResult> {
  const prepared = o.prepared ?? (await prepareOf(fx, h));
  return fx.runtime.transaction((tx) =>
    publishGenerated(tx, {
      attemptId: o.attemptId ?? h.attemptId,
      executorRef: o.executorRef ?? h.executorRef,
      prepared,
    }),
  );
}

export interface Step {
  readonly h: WorkingHarness;
  readonly result: PublicationResult;
}

/** Foundation story: launch, write, seal, publish. */
export async function publishedFoundation(
  fx: StoryPlayFixture,
  files: Readonly<Record<string, string>> = { 'lore/a.md': 'Alpha lore' },
  references: readonly { collectionId: string; edition: number }[] = [],
): Promise<Step & { storyId: string }> {
  const story = await launchHeld(fx, references);
  const h = await openManaged(fx, story);
  await sealFoundation(h, files);
  const result = await publish(fx, h);
  return { h, result, storyId: story.storyId };
}

/** An opening-start admission over the foundation and its harness. */
export async function startOpeningStep(
  fx: StoryPlayFixture,
  storyId: string,
): Promise<WorkingHarness> {
  const r = await admit(fx.runtime, {
    kind: 'opening-start',
    actor: alice,
    commandKey: key(),
    storyId,
    terms: {},
    texts: {},
  } as never);
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  if (r.kind !== 'admitted') throw new Error('unreachable');
  return openManaged(fx, { ...r, storyId });
}

/** A decision admission over the head passage and its harness. */
export async function startDecisionStep(
  fx: StoryPlayFixture,
  storyId: string,
  expectedPublicationId: string,
  optionOrdinal = 0,
): Promise<WorkingHarness> {
  const r = await admit(fx.runtime, {
    kind: 'decision',
    actor: alice,
    commandKey: key(),
    storyId,
    expectedPublicationId,
    optionOrdinal,
    terms: {},
    texts: {},
  } as never);
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  if (r.kind !== 'admitted') throw new Error('unreachable');
  return openManaged(fx, { ...r, storyId });
}

export interface Chain {
  readonly storyId: string;
  readonly foundation: Step;
  readonly opening: Step;
  readonly continuation: Step;
}

/** Foundation, opening passage (ordinal 1) and continuation (ordinal 2), all generated. */
export async function publishedChain(
  fx: StoryPlayFixture,
  o: {
    files?: Readonly<Record<string, string>>;
    openingFiles?: Readonly<Record<string, string>>;
    continuationFiles?: Readonly<Record<string, string>>;
  } = {},
): Promise<Chain> {
  const foundation = await publishedFoundation(fx, o.files);
  const storyId = foundation.storyId;
  const h1 = await startOpeningStep(fx, storyId);
  await sealPassage(h1, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'Opening passage text.' },
    files: o.openingFiles ?? {},
  });
  const opening = { h: h1, result: await publish(fx, h1) };
  const h2 = await startDecisionStep(fx, storyId, opening.result.publicationId, 0);
  await sealPassage(h2, 'continuation', {
    chapter: { path: 'chapter-2.md', text: 'Continuation passage text.' },
    files: o.continuationFiles ?? {},
  });
  const continuation = { h: h2, result: await publish(fx, h2) };
  return { storyId, foundation: { h: foundation.h, result: foundation.result }, opening, continuation };
}

/**
 * A competing edition committed straight to the story's managed collection (as another
 * publisher would), so that an already prepared edition is stale.
 */
export async function competingEdition(
  fx: StoryPlayFixture,
  storyId: string,
  baseEdition: number,
): Promise<void> {
  const collectionId = await withMigrator(
    fx,
    async (c) =>
      (
        await c.query(
          'select managed_collection_id as id from story where id = $1',
          [storyId],
        )
      ).rows[0].id as string,
  );
  const scope = { scopeId: `story:${storyId}`, actorId: alice.userId };
  const result = prepareManagedEdition(scope, {
    collectionId,
    operationId: randomUUID(),
    baseEdition,
    changes: [
      {
        kind: 'create',
        path: `competing/${randomUUID().slice(0, 8)}.md`,
        title: 'Competing',
        mediaType: 'text/plain; charset=utf-8',
        body: 'a competing edition',
      },
    ],
  });
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') throw new Error('unreachable');
  await fx.runtime.transaction(async (tx) => {
    const r = await commitManagedEdition(tx, scope, result.prepared);
    assert.equal(r.kind, 'committed');
  });
}

/** Counts of the rows a publication would write, for rollback assertions. */
export async function writeCounts(
  fx: StoryPlayFixture,
  storyId: string,
): Promise<Record<string, number>> {
  return withMigrator(fx, async (c) => {
    const one = async (text: string) =>
      (await c.query(text, [storyId])).rows[0].n as number;
    return {
      publications: await one(
        'select count(*)::int as n from story_publication where story_id = $1',
      ),
      publicationDocuments: await one(
        `select count(*)::int as n from story_publication_document d
         join story_publication p on p.id = d.publication_id where p.story_id = $1`,
      ),
      atHand: await one(
        `select count(*)::int as n from story_publication_at_hand a
         join story_publication p on p.id = a.publication_id where p.story_id = $1`,
      ),
      drafts: await one(
        'select count(*)::int as n from story_retained_draft where story_id = $1',
      ),
      draftsReleased: await one(
        'select count(*)::int as n from story_retained_draft where story_id = $1 and released_at_sequence is not null',
      ),
      editions: await one(
        `select count(*)::int as n from collection_edition e
         join story s on s.managed_collection_id = e.collection_id where s.id = $1`,
      ),
      collectionContent: await one(
        `select count(*)::int as n from collection_content e
         join story s on s.managed_collection_id = e.collection_id where s.id = $1`,
      ),
    };
  });
}

/** The working document id of a path in a working set (created or base), any area. */
export async function workingDocumentId(
  fx: StoryPlayFixture,
  h: WorkingHarness,
  area: WorkingArea,
  path: string,
): Promise<string> {
  const rows = await withMigrator(
    fx,
    async (c) =>
      (
        await c.query(
          `select document_id from working_file
           where working_set_id = $1 and area = $2 and path = $3 and state = 'live'`,
          [h.setId, area, path],
        )
      ).rows,
  );
  assert.equal(rows.length, 1, `no live working file ${area}:${path}`);
  return rows[0].document_id as string;
}

/**
 * Records one OK effect carrying served observations through the real `recordEffect`
 * (the tool binding that would write them belongs to a later Change).
 */
export async function recordServed(
  fx: StoryPlayFixture,
  h: WorkingHarness,
  observations: readonly { scope: string; documentId: string }[],
  status: 'ok' | 'failed' | 'recoverable' = 'ok',
  toolName = 'read_file',
): Promise<void> {
  effects += 1;
  const effectKey = `served-${effects}-${randomUUID().slice(0, 6)}`;
  await fx.runtime.transaction((tx) =>
    recordEffect(tx, {
      attemptId: h.attemptId,
      invocation: {
        effectKey,
        intentSha256: sha256(effectKey),
        toolName,
        toolVersion: '1',
        observe: () => undefined,
      },
      status,
      served: observations.map((o) => ({
        scope: o.scope,
        document_id: o.documentId,
        revision: 1,
      })),
    }),
  );
}
