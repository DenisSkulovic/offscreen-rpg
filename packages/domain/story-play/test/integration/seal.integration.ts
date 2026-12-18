// WVW-08 T06b part 2 native suite: the seal (`sealProposal`) and the writer composition over the
// real database. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. No model, no network:
// the model is a scripted `generateStep` port.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { CodecBusyError } from '@offscreen/text-versioning';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import { MAX_BATCH_BYTES } from '@offscreen/document-collections';
import { lockContentScopeShared } from '../../src/content/locks.js';
import { eraseContent } from '../../src/content/erase.js';
import { prepareContent, putContent } from '../../src/content/write.js';
import { readContentTexts } from '../../src/content/read.js';
import { passagePathFor } from '../../src/publication/prepare.js';
import { ContentCorruptRefusal } from '../../src/workspace/file-errors.js';
import { MoveRefusal } from '../../src/workspace/move.js';
import { resolveWorkingEffect } from '../../src/workspace/resolve.js';
import { composeWriterMission } from '../../src/writing/compose-mission.js';
import { runWriterTurn } from '../../src/writing/run.js';
import {
  sealedDigestOf,
  sealProposal,
  type SealedProposal,
} from '../../src/publication/submit-proposal.js';
import { submitProposalOperation } from '../../src/writing/tools/submit.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  attemptRow,
  baseReader,
  contentRowCount,
  digest,
  initProposal,
  insertActiveDrafts,
  openOpening,
  openingProposal,
  proposals,
  recordPublishedDocument,
  scriptedPorts,
  sealContext,
  sealFacts,
  sealInvocation,
  toolCall,
} from '../fixtures/seal.js';
import {
  bounded,
  effectRows,
  headRow,
  newBaseCollection,
  openWorking,
  queryRows,
  sha256,
  waitForBlocked,
  withSuperuser,
} from '../fixtures/rows.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

/** A signal that is never aborted. */
const live = new AbortController().signal;

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface LockTypeCountRow extends Record<string, unknown> {
  locktype: string;
  n: number;
}

interface EffectStatusRow extends Record<string, unknown> {
  status: string;
}

interface ContentDigestRow extends Record<string, unknown> {
  class: string;
  media_type: string;
  n: number;
  erased_at: string | null;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

/** The refusal a seal raised, as the owner's `LocalToolRefusal`. */
async function refusedWith(run: Promise<unknown>): Promise<LocalToolRefusal> {
  try {
    await run;
  } catch (error) {
    assert.ok(error instanceof LocalToolRefusal, String(error));
    return error;
  }
  assert.fail('the seal was not refused');
}

type SealTx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * The real database with hooks around the seal's writing transaction, which is the second
 * one a seal opens (the first is the read-only preflight, the third records a refusal).
 */
function aroundSealTransaction(
  db: Db,
  hooks: {
    before?: () => Promise<void>;
    start?: (tx: SealTx) => void;
    body?: () => void;
    committed?: () => void;
  },
): Db {
  let transactions = 0;
  return {
    execute: db.execute.bind(db),
    transaction: async (
      run: Parameters<Db['transaction']>[0],
      config?: Parameters<Db['transaction']>[1],
    ) => {
      transactions += 1;
      if (transactions !== 2) {
        return db.transaction(run, config);
      }
      await hooks.before?.();
      const result = await db.transaction(async (tx) => {
        hooks.start?.(tx);
        const value = await run(tx);
        hooks.body?.();
        return value;
      }, config);
      hooks.committed?.();
      return result;
    },
  } as unknown as Db;
}

/** Holds one lock in another session while `run` executes. */
async function whileLocked<T>(
  statement: string,
  params: unknown[],
  run: (release: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query(statement, params);
    return await run(async () => {
      await holder.query('commit');
    });
  } finally {
    await holder.end();
  }
}

/** Nothing was sealed, receipted or recorded, and the pool still serves queries. */
async function assertStoppedWithoutEffect(
  h: Awaited<ReturnType<typeof openOpening>>,
  probe: ReturnType<typeof sealInvocation>,
  seal: Promise<unknown>,
): Promise<void> {
  const refusal = await bounded(refusedWith(seal));
  assert.equal(refusal.refusal, 'recoverable');
  assert.equal(refusal.code, 'busy');
  assert.deepEqual(probe.observed, [
    { kind: 'known-no-effect', reason: 'busy' },
  ]);
  const row = await attemptRow(h);
  assert.equal(row.status, 'running');
  assert.equal(row.sealed_digest, null);
  assert.deepEqual(await sealFacts(h, probe.invocation.effectKey), {
    receipts: 0,
    effectStatus: undefined,
  });
  await bounded(fx.runtime.execute(sql`select 1`));
}

test('a seal replay after a lost acknowledgement resolves to the same sealed digest', async () => {
  const h = await openOpening(fx, admin, {
    base: { 'lore/a.md': 'Alpha lore' },
  });
  await h.mount().fs.writeFile('chapter.md', 'The chapter text.');
  const ctx = sealContext(h);
  const probe = sealInvocation('seal-lost-ack', 'submit one');
  const proposal = openingProposal({
    kind: 'selected-file',
    path: '/story/chapter.md',
  });
  const { sealed } = await sealProposal(ctx, proposal, probe.invocation, live);
  assert.match(sealed, /^[0-9a-f]{64}$/);
  assert.deepEqual(probe.observed, [{ kind: 'known-applied' }]);

  // The acknowledgement was lost: the caller asks by effect key and intent.
  const asked = {
    attemptId: h.attemptId,
    executorRef: h.executorRef,
    userId: h.owner.userId,
    effectKey: 'seal-lost-ack',
  };
  const resolved = await resolveWorkingEffect(fx.runtime, {
    ...asked,
    intentSha256: sha256('submit one'),
  });
  if (resolved.kind !== 'stored') {
    assert.fail(`expected stored resolve, got ${resolved.kind}`);
  }
  assert.equal(resolved.result.kind, 'seal');
  assert.equal(resolved.result.digest, sealed);
  // The stored digest is the digest of the stored sealed proposal, recomputed independently.
  const row = await attemptRow(h);
  assert.equal(row.status, 'sealed');
  assert.equal(row.sealed_digest, sealed);
  assert.equal(
    sealedDigestOf(
      { storyId: h.storyId, attemptId: h.attemptId },
      row.sealed_proposal as unknown as SealedProposal,
    ),
    sealed,
  );
  // The same key with another intent is held, never mistaken for the seal.
  assert.deepEqual(
    await resolveWorkingEffect(fx.runtime, {
      ...asked,
      intentSha256: sha256('another intent'),
    }),
    { kind: 'held' },
  );
  // The model's retry of the sealed attempt is fenced out and changes nothing.
  await assert.rejects(
    sealProposal(
      ctx,
      proposal,
      sealInvocation('seal-lost-ack', 'submit one').invocation,
      live,
    ),
    (e) => e instanceof LocalToolRefusal && e.refusal === 'denied',
  );
  assert.equal((await attemptRow(h)).sealed_digest, sealed);
  const receipts = await rows<CountRow>(
    `select count(*)::int as n from working_receipt where working_set_id = $1 and result->>'kind' = 'seal'`,
    [h.setId],
  );
  assert.equal(headRow(receipts, 'seal receipt count').n, 1);
});

test('every seal refusal rolls back atomically: the attempt stays running, nothing is sealed, the model can correct', async () => {
  const h = await openOpening(fx, admin, {
    base: { 'lore/a.md': 'Alpha lore' },
  });
  await h.mount().fs.writeFile('good.md', 'A good chapter.');
  await h.mount().fs.writeFile('other.md', 'Another file.');
  await h.mount('scratch').fs.writeFile('s.md', 'private note');
  const refusals: [string, ReturnType<typeof openingProposal>, string][] = [
    ['passage-required', initProposal(), 'passage-required'],
    [
      'duplicate selection',
      openingProposal(
        { kind: 'selected-file', path: '/story/good.md' },
        { changes: [{ path: '/story/good.md' }] },
      ),
      'duplicate-document',
    ],
    [
      'scratch change',
      openingProposal(
        { kind: 'selected-file', path: '/story/good.md' },
        { changes: [{ path: '/scratch/s.md' }] },
      ),
      'scratch-path',
    ],
    [
      'unchanged base document',
      openingProposal(
        { kind: 'selected-file', path: '/story/good.md' },
        { changes: [{ path: '/story/lore/a.md' }] },
      ),
      'no-change',
    ],
    [
      'passage outside the candidate',
      openingProposal({ kind: 'selected-file', path: '/scratch/s.md' }),
      'passage-outside-candidate',
    ],
    [
      'retain of an untouched base document',
      openingProposal(
        { kind: 'direct', text: 'direct text never stored' },
        { privateRetain: ['/story/lore/a.md'] },
      ),
      'retain-not-found',
    ],
    [
      'duplicate retain',
      openingProposal(
        { kind: 'direct', text: 'direct text never stored' },
        { privateRetain: ['/scratch/s.md', '/scratch/s.md'] },
      ),
      'duplicate-retain',
    ],
  ];
  for (const [name, proposal, code] of refusals) {
    const probe = sealInvocation();
    const refusal = await refusedWith(
      sealProposal(sealContext(h), proposal, probe.invocation, live),
    );
    assert.equal(refusal.code, code, name);
    assert.equal(refusal.refusal, 'recoverable', name);
    assert.deepEqual(
      probe.observed,
      [{ kind: 'known-no-effect', reason: code }],
      name,
    );
    const row = await attemptRow(h);
    assert.equal(row.status, 'running', name);
    assert.equal(row.sealed_digest, null, name);
    assert.equal(row.sealed_proposal, null, name);
    assert.deepEqual(
      await sealFacts(h, probe.invocation.effectKey),
      { receipts: 0, effectStatus: 'recoverable' },
      name,
    );
  }
  assert.equal(await contentRowCount(h, 'direct text never stored'), 0);

  // The attempt is still writable and a corrected proposal seals.
  await h.mount().fs.writeFile('good.md', 'A better chapter.');
  const ok = sealInvocation();
  const { sealed } = await sealProposal(
    sealContext(h),
    openingProposal({ kind: 'selected-file', path: '/story/good.md' }),
    ok.invocation,
    live,
  );
  assert.equal((await attemptRow(h)).sealed_digest, sealed);
});

test('a failure after the passage content is written leaves no content, receipt, effect or sealed status', async () => {
  const h = await openOpening(fx, admin);
  const text = 'A direct passage that must vanish with the failed seal.';
  // Fault injection as the migrator: sealing the attempt fails after putContent ran.
  await admin.query(`
    create function seal_fault() returns trigger language plpgsql as
    $$ begin if new.status = 'sealed' then raise exception 'injected seal fault'; end if; return new; end $$`);
  await admin.query(
    `create trigger seal_fault before update on story_play_attempt for each row execute function seal_fault()`,
  );
  const probe = sealInvocation();
  try {
    await assert.rejects(
      sealProposal(
        sealContext(h),
        openingProposal({ kind: 'direct', text }),
        probe.invocation,
        live,
      ),
      (e) =>
        String((e as { cause?: unknown }).cause ?? e).includes(
          'injected seal fault',
        ),
    );
  } finally {
    await admin.query('drop trigger seal_fault on story_play_attempt');
    await admin.query('drop function seal_fault()');
  }
  assert.equal(
    await contentRowCount(h, text),
    0,
    'the direct passage content rolled back',
  );
  const row = await attemptRow(h);
  assert.equal(row.status, 'running');
  assert.equal(row.sealed_digest, null);
  assert.deepEqual(await sealFacts(h, probe.invocation.effectKey), {
    receipts: 0,
    effectStatus: undefined,
  });
  // No fact was observed: the invocation is unknown, never a false known-no-effect.
  assert.deepEqual(probe.observed, []);
  // Without the fault the same proposal seals.
  const retry = sealInvocation();
  await sealProposal(
    sealContext(h),
    openingProposal({ kind: 'direct', text }),
    retry.invocation,
    live,
  );
  assert.equal(await contentRowCount(h, text), 1);
});

test('seal saturation rolls back every seal write, keeps the recoverable effect, and the same call then seals', async () => {
  const h = await openOpening(fx, admin);
  const text = 'A direct passage that meets a saturated codec.';
  const proposal = openingProposal({ kind: 'direct', text });
  const ctx = sealContext(h);
  // Injected at the end of the seal transaction body: every seal write is already made, none committed.
  const db = aroundSealTransaction(ctx.db, {
    body: () => {
      throw new CodecBusyError();
    },
  });
  const probe = sealInvocation('seal-busy', 'submit busy');
  const refusal = await refusedWith(
    sealProposal({ ...ctx, db }, proposal, probe.invocation, live),
  );
  assert.equal(refusal.refusal, 'recoverable');
  assert.equal(refusal.code, 'busy');
  assert.deepEqual(
    probe.observed.map((o) => o.kind),
    ['known-no-effect'],
  );
  assert.equal(await contentRowCount(h, text), 0);
  const row = await attemptRow(h);
  assert.equal(row.status, 'running');
  assert.equal(row.sealed_digest, null);
  assert.deepEqual(await sealFacts(h, 'seal-busy'), {
    receipts: 0,
    effectStatus: 'recoverable',
  });

  // The same effect key and intent seal once capacity is back.
  const retry = sealInvocation('seal-busy', 'submit busy');
  await sealProposal(ctx, proposal, retry.invocation, live);
  assert.equal((await attemptRow(h)).status, 'sealed');
  assert.deepEqual(await sealFacts(h, 'seal-busy'), {
    receipts: 1,
    effectStatus: 'ok',
  });
});

test('a seal racing a write is serialized by the working_set lock: the write queued behind it is fenced out', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('race.md', 'before the seal');
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query('select 1 from working_set where id = $1 for update', [
      h.setId,
    ]);
    const probe = sealInvocation();
    const seal = sealProposal(
      sealContext(h),
      openingProposal({ kind: 'selected-file', path: '/story/race.md' }),
      probe.invocation,
      live,
    );
    const settledSeal = seal.then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    );
    // The seal holds the attempt row and waits for the working set (the holder's row lock).
    await waitForBlocked(fx, 1);
    const write = h.mount().fs.writeFile('race.md', 'after the seal');
    const settledWrite = write.then(
      () => ({ ok: true as const }),
      (e: unknown) => ({ ok: false as const, e }),
    );
    // The write waits behind the seal on the attempt row: two distinct ungranted lock waits.
    await waitForBlocked(fx, 2);
    const waits = await withSuperuser(fx, (o) =>
      queryRows<LockTypeCountRow>(
        o,
        `select locktype, count(*)::int as n from pg_locks
           where not granted and database = (select oid from pg_database where datname = current_database())
              or (not granted and locktype in ('transactionid', 'tuple'))
           group by locktype order by locktype`,
      ),
    );
    assert.ok(
      waits.reduce((n, r) => n + r.n, 0) >= 2,
      `expected two ungranted lock requests, saw ${JSON.stringify(waits)}`,
    );
    await holder.query('commit');
    const [sealed, written] = await bounded(
      Promise.all([settledSeal, settledWrite]),
    );
    assert.equal(sealed.ok, true, JSON.stringify(sealed));
    assert.equal(written.ok, false);
    assert.ok(
      (written as { e: unknown }).e instanceof AuthorityDenied,
      String((written as { e: unknown }).e),
    );
    // The seal captured the pre-write body; the write appended nothing.
    const row = await attemptRow(h);
    assert.equal(row.status, 'sealed');
    const passage = (row.sealed_proposal as unknown as SealedProposal).passage;
    assert.equal(passage?.digest, digest('before the seal'));
  } finally {
    await holder.end();
  }
  const revs = await rows<CountRow>(
    'select count(*)::int as n from story_play_working_revision where working_set_id = $1',
    [h.setId],
  );
  assert.equal(headRow(revs, 'revision count').n, 1);
});

test('a sealed attempt blocks every later fenced write, move, delete and seal', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('s.md', 'sealed body');
  const first = sealInvocation();
  await sealProposal(
    sealContext(h),
    openingProposal({ kind: 'selected-file', path: '/story/s.md' }),
    first.invocation,
    live,
  );
  const before = await rows<CountRow>(
    'select count(*)::int as n from story_play_working_revision where working_set_id = $1',
    [h.setId],
  );
  await assert.rejects(
    h.mount().fs.writeFile('s.md', 'late edit'),
    AuthorityDenied,
  );
  await assert.rejects(
    h.mount().fs.writeFile('new.md', 'late file'),
    AuthorityDenied,
  );
  await assert.rejects(h.mount().fs.moveFile('s.md', 't.md'), AuthorityDenied);
  await assert.rejects(h.mount().fs.deleteFile('s.md'), AuthorityDenied);
  await assert.rejects(
    sealProposal(
      sealContext(h),
      openingProposal({ kind: 'selected-file', path: '/story/s.md' }),
      sealInvocation().invocation,
      live,
    ),
    (e) => e instanceof LocalToolRefusal && e.refusal === 'denied',
  );
  const after = await rows<CountRow>(
    'select count(*)::int as n from story_play_working_revision where working_set_id = $1',
    [h.setId],
  );
  assert.equal(
    headRow(after, 'revision count after').n,
    headRow(before, 'revision count before').n,
  );
});

test('the provider and the seal both refuse an earlier passage as published-passage; a supporting document stays editable', async () => {
  const h = await openOpening(fx, admin, {
    base: {
      'old/passage.md': 'The old passage.',
      'old/note.md': 'A supporting note.',
      'old/free.md': 'Free text.',
    },
  });
  const passageMeta = h.base.documents.get('old/passage.md');
  const noteMeta = h.base.documents.get('old/note.md');
  assert.ok(passageMeta && noteMeta);
  const passageDoc = passageMeta.documentId;
  const noteDoc = noteMeta.documentId;
  // Editing before publication is allowed (the control), then the passage is published.
  await h.mount().fs.writeFile('old/passage.md', 'The old passage, revised.');
  await recordPublishedDocument(
    h,
    [
      { documentId: passageDoc, role: 'passage' },
      { documentId: noteDoc, role: 'supporting' },
    ],
    h.foundationId,
  );

  const refused = async (
    run: Promise<unknown>,
    what: string,
    mount: ReturnType<typeof h.mount>,
  ) => {
    await assert.rejects(
      run,
      (e) => e instanceof MoveRefusal && e.code === 'published-passage',
      what,
    );
    assert.deepEqual(
      mount.observed,
      [{ kind: 'known-no-effect', reason: 'MoveRefusal' }],
      what,
    );
    const effect = await rows<EffectStatusRow>(
      `select status from story_play_tool_effect where attempt_id = $1 and effect_key = $2`,
      [h.attemptId, mount.invocation.effectKey],
    );
    assert.equal(
      headRow(effect, 'tool effect status').status,
      'recoverable',
      what,
    );
  };
  const w = h.mount();
  await refused(w.fs.writeFile('old/passage.md', 'tampered'), 'write', w);
  const d = h.mount();
  await refused(d.fs.deleteFile('old/passage.md'), 'delete', d);
  const m = h.mount();
  await refused(m.fs.moveFile('old/passage.md', 'old/renamed.md'), 'move', m);
  assert.equal(
    await h.mount().fs.readFile('old/passage.md'),
    'The old passage, revised.',
  );
  // The supporting-role document is not protected.
  await h.mount().fs.writeFile('old/note.md', 'A supporting note, edited.');
  await h.mount().fs.writeFile('old/free.md', 'Free text, edited.');

  // The seal refuses the passage again (a change made before it was published).
  const probe = sealInvocation();
  const refusal = await refusedWith(
    sealProposal(
      sealContext(h),
      openingProposal(
        { kind: 'selected-file', path: '/story/old/free.md' },
        { changes: [{ path: '/story/old/passage.md' }] },
      ),
      probe.invocation,
      live,
    ),
  );
  assert.equal(refusal.code, 'published-passage');
  assert.equal((await attemptRow(h)).status, 'running');
  assert.equal((await sealFacts(h, probe.invocation.effectKey)).receipts, 0);
  // The same proposal over the supporting note seals.
  const ok = sealInvocation();
  await sealProposal(
    sealContext(h),
    openingProposal(
      { kind: 'selected-file', path: '/story/old/free.md' },
      { changes: [{ path: '/story/old/note.md' }] },
    ),
    ok.invocation,
    live,
  );
  assert.equal((await attemptRow(h)).status, 'sealed');
});

test('a corrupt-content read stores a failed effect and substitutes nothing', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('c.md', 'a body that will be corrupted');
  await rows(
    'update story_play_content set payload = $3 where story_id = $1 and digest = $2',
    [
      h.storyId,
      digest('a body that will be corrupted'),
      Buffer.from('garbage'),
    ],
  );
  const read = h.mount('candidate', { effectKey: 'read-corrupt' });
  await assert.rejects(read.fs.readFile('c.md'), ContentCorruptRefusal);
  assert.deepEqual(
    read.observed.map((o) => o.kind),
    ['known-no-effect'],
  );
  const stored = (await effectRows(fx, h.attemptId)).find(
    (r) => r.effect_key === 'read-corrupt',
  );
  assert.equal(stored?.status, 'failed');
  assert.equal((await attemptRow(h)).status, 'running');
});

test('a direct passage is stored through putContent; an erased digest is refused with nothing sealed', async () => {
  const h = await openOpening(fx, admin);
  const text = 'A direct passage, written by the model.';
  const probe = sealInvocation();
  const { sealed } = await sealProposal(
    sealContext(h),
    openingProposal({ kind: 'direct', text }),
    probe.invocation,
    live,
  );
  const stored = await rows<ContentDigestRow>(
    `select class, media_type, byte_length::int as n, erased_at from story_play_content where story_id = $1 and digest = $2`,
    [h.storyId, digest(text)],
  );
  const content = headRow(stored, 'stored content row');
  assert.equal(content.class, 'authoritative');
  assert.equal(content.media_type, 'text/plain; charset=utf-8');
  assert.equal(content.n, Buffer.byteLength(text));
  const row = await attemptRow(h);
  const passage = (row.sealed_proposal as unknown as SealedProposal).passage;
  assert.deepEqual(
    {
      kind: passage?.kind,
      digest: passage?.digest,
      path: passage?.path,
      documentId: passage?.documentId,
    },
    { kind: 'direct', digest: digest(text), path: null, documentId: null },
  );
  assert.equal(row.sealed_digest, sealed);
  assert.equal(
    (
      await fx.runtime.transaction((tx) =>
        readContentTexts(tx, h.storyId, [digest(text)]),
      )
    ).get(digest(text)),
    text,
  );

  // An erased body: the digest exists in the story, then is erased; offering that text is refused.
  const g = await openOpening(fx, admin);
  const erasedText = 'A passage whose body was erased.';
  await fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, g.storyId);
    await putContent(
      tx,
      g.storyId,
      await prepareContent({ text: erasedText }),
      'text/plain; charset=utf-8',
      'authoritative',
    );
  });
  assert.equal(
    (await eraseContent(fx.runtime, g.storyId, digest(erasedText))).kind,
    'erased',
  );
  const erased = sealInvocation();
  const refusal = await refusedWith(
    sealProposal(
      sealContext(g),
      openingProposal({ kind: 'direct', text: erasedText }),
      erased.invocation,
      live,
    ),
  );
  assert.equal(refusal.code, 'content-erased');
  assert.equal(refusal.refusal, 'recoverable');
  assert.equal((await attemptRow(g)).status, 'running');
  assert.deepEqual(await sealFacts(g, erased.invocation.effectKey), {
    receipts: 0,
    effectStatus: 'recoverable',
  });
});

test("draft capacity is checked against the real rows, and another story's draft is unknown", async () => {
  // Count: 32 active drafts; one retained file is refused, releasing one makes room.
  const full = await openOpening(fx, admin);
  const ids = await insertActiveDrafts(full, full.storyId, 32, 10);
  await full.mount('scratch').fs.writeFile('keep.md', 'retain me');
  const refusal = await refusedWith(
    sealProposal(
      sealContext(full),
      openingProposal(
        { kind: 'direct', text: 'p1' },
        { privateRetain: ['/scratch/keep.md'] },
      ),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(refusal.code, 'draft-count');
  assert.equal((await attemptRow(full)).status, 'running');
  assert.equal(await contentRowCount(full, 'p1'), 0);
  await sealProposal(
    sealContext(full),
    openingProposal(
      { kind: 'direct', text: 'p1' },
      {
        privateRetain: ['/scratch/keep.md'],
        releaseDrafts: [headRow(ids, 'draft id')],
      },
    ),
    sealInvocation().invocation,
    live,
  );
  assert.equal((await attemptRow(full)).status, 'sealed');

  // Bytes: one active draft at the 8 MiB limit leaves no room for one more byte until it is released.
  const heavy = await openOpening(fx, admin);
  const bigDrafts = await insertActiveDrafts(
    heavy,
    heavy.storyId,
    1,
    8 * 1024 * 1024,
  );
  await heavy.mount('scratch').fs.writeFile('keep.md', 'x');
  const bytes = await refusedWith(
    sealProposal(
      sealContext(heavy),
      openingProposal(
        { kind: 'direct', text: 'p2' },
        { privateRetain: ['/scratch/keep.md'] },
      ),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(bytes.code, 'draft-bytes');
  await sealProposal(
    sealContext(heavy),
    openingProposal(
      { kind: 'direct', text: 'p2' },
      {
        privateRetain: ['/scratch/keep.md'],
        releaseDrafts: [headRow(bigDrafts, 'big draft id')],
      },
    ),
    sealInvocation().invocation,
    live,
  );

  // Another story's draft is not this story's: unknown-draft, nothing sealed.
  const mine = await openOpening(fx, admin);
  const other = await openOpening(fx, admin);
  const foreignDrafts = await insertActiveDrafts(other, other.storyId, 1, 10);
  const unknown = await refusedWith(
    sealProposal(
      sealContext(mine),
      openingProposal(
        { kind: 'direct', text: 'p3' },
        { releaseDrafts: [headRow(foreignDrafts, 'foreign draft id')] },
      ),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(unknown.code, 'unknown-draft');
  assert.equal((await attemptRow(mine)).status, 'running');
  assert.equal(await contentRowCount(mine, 'p3'), 0);
});

test('the seal refuses a context that disagrees with the locked rows, and a retained path held by an active draft', async () => {
  const h = await openOpening(fx, admin);
  await h.mount('scratch').fs.writeFile('keep.md', 'retain me');
  const proposal = openingProposal({ kind: 'direct', text: 'ctx passage' });
  const purpose = await refusedWith(
    sealProposal(
      { ...sealContext(h), purpose: 'continuation' },
      proposal,
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(purpose.code, 'purpose-mismatch');
  const edition = await refusedWith(
    sealProposal(
      { ...sealContext(h), baseEdition: h.base.edition + 1 },
      proposal,
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(edition.code, 'base-edition-mismatch');
  // A retained path equal to an active draft's path is refused unless that draft is released.
  const activeDrafts = await insertActiveDrafts(h, h.storyId, 1, 10, [
    '/scratch/keep.md',
  ]);
  const held = await refusedWith(
    sealProposal(
      sealContext(h),
      openingProposal(
        { kind: 'direct', text: 'ctx passage' },
        { privateRetain: ['/scratch/keep.md'] },
      ),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(held.code, 'draft-path-active');
  assert.equal((await attemptRow(h)).status, 'running');
  assert.equal(await contentRowCount(h, 'ctx passage'), 0);
  await sealProposal(
    sealContext(h),
    openingProposal(
      { kind: 'direct', text: 'ctx passage' },
      {
        privateRetain: ['/scratch/keep.md'],
        releaseDrafts: [headRow(activeDrafts, 'draft to release')],
      },
    ),
    sealInvocation().invocation,
    live,
  );
  assert.equal((await attemptRow(h)).status, 'sealed');
});

test('retaining: a real working scratch file is snapshotted; an untouched base document is retain-not-found', async () => {
  const h = await openWorking(fx, { base: { 'lore/a.md': 'Alpha lore' } });
  await h.mount('scratch').fs.writeFile('notes/n.md', 'scratch notes');
  await h.mount().fs.writeFile('story-edit.md', 'candidate text');
  await h.mount().fs.writeFile('lore/a.md', 'Alpha lore, edited');
  const missing = await refusedWith(
    sealProposal(
      sealContext(h, 'initialization'),
      initProposal({ privateRetain: ['/story/lore/b.md'] }),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(missing.code, 'retain-not-found');
  // An untouched base document: no working body. Use a second set to keep this one editable.
  const g = await openWorking(fx, { base: { 'lore/a.md': 'Alpha lore' } });
  const untouched = await refusedWith(
    sealProposal(
      sealContext(g, 'initialization'),
      initProposal({ privateRetain: ['/story/lore/a.md'] }),
      sealInvocation().invocation,
      live,
    ),
  );
  assert.equal(untouched.code, 'retain-not-found');
  assert.equal((await attemptRow(g)).status, 'running');

  const probe = sealInvocation();
  await sealProposal(
    sealContext(h, 'initialization'),
    initProposal({
      changes: [{ path: '/story/lore/a.md' }, { path: '/story/story-edit.md' }],
      privateRetain: ['/scratch/notes/n.md', '/story/lore/a.md'],
    }),
    probe.invocation,
    live,
  );
  const sealed = (await attemptRow(h))
    .sealed_proposal as unknown as SealedProposal;
  assert.deepEqual(sealed.privateRetain, [
    {
      path: '/scratch/notes/n.md',
      digest: digest('scratch notes'),
      byteLength: 13,
    },
    {
      path: '/story/lore/a.md',
      digest: digest('Alpha lore, edited'),
      byteLength: 18,
    },
  ]);
  assert.deepEqual(
    sealed.changes.map((c) => [c.kind, c.path]),
    [
      ['modified', 'lore/a.md'],
      ['added', 'story-edit.md'],
    ],
  );
  assert.equal(sealed.passage, null);
});

test('composeWriterMission over the real database: read a base document, grep the story and scratch mounts, edit and submit, ending sealed', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/a.md': 'Alpha is the first star.\nBeta follows.' },
  });
  const reader = baseReader(h);
  const mission = await composeWriterMission(
    fx.runtime,
    { attemptId: h.attemptId, executorRef: h.executorRef },
    {
      loadContext: () =>
        Promise.resolve({
          userId: h.owner.userId,
          profileBody: 'A careful writer.',
          missionContext: 'Initialize the story.',
          direction: 'Edit the lore.',
          atHand: [],
          references: [],
        }),
      readBase: reader.readBase,
      seal: submitProposalOperation(sealContext(h, 'initialization')),
    },
  );
  assert.equal(mission.purpose, 'initialization');
  const { ports, log } = scriptedPorts(mission, [
    proposals(toolCall('c1', 'read_file', { path: '/story/lore/a.md' })),
    proposals(toolCall('c2', 'grep', { pattern: 'Alpha' })),
    proposals(
      toolCall('c3', 'edit_file', {
        path: '/story/lore/a.md',
        old_string: 'Alpha is the first star.',
        new_string: 'Alpha is the oldest star.',
      }),
    ),
    proposals(
      toolCall('c4', 'submit_proposal', {
        changes: [{ path: '/story/lore/a.md' }],
        privateRetain: [],
        releaseDrafts: [],
      }),
    ),
  ]);
  const outcome = await runWriterTurn(ports, mission, {
    turnId: 'turn',
    deadlineAt: Date.now() + 60_000,
  });
  assert.equal(outcome.code, 'ok', JSON.stringify([outcome, log]));
  assert.deepEqual(
    log.map((l) => [l.name, l.kind]),
    [
      ['read_file', 'ok'],
      ['grep', 'ok'],
      ['edit_file', 'ok'],
      ['submit_proposal', 'ok'],
    ],
  );
  // The base document came through the real readBase, by its collection digest.
  const loreDoc = h.base.documents.get('lore/a.md');
  assert.ok(loreDoc);
  assert.deepEqual(reader.calls.slice(0, 1), [loreDoc.digest]);
  // The grep covered the working candidate.
  const grepLog = log[1];
  assert.ok(grepLog);
  const grepPaths = (
    grepLog.outcome as { output: { matches: { path: string }[] } }
  ).output.matches.map((m) => m.path);
  assert.ok(
    grepPaths.some((p) => p.startsWith('/story/')),
    JSON.stringify(grepPaths),
  );

  // The attempt is sealed over the edited document, and the effect ordinals are contiguous.
  const row = await attemptRow(h);
  assert.equal(row.status, 'sealed');
  assert.ok(row.sealed_digest);
  const sealed = row.sealed_proposal as unknown as SealedProposal;
  assert.deepEqual(
    sealed.changes.map((c) => [c.kind, c.path, c.bodySha256]),
    [
      [
        'modified',
        'lore/a.md',
        digest('Alpha is the oldest star.\nBeta follows.'),
      ],
    ],
  );
  const effects = await effectRows(fx, h.attemptId);
  assert.deepEqual(
    effects.map((e) => e.ordinal),
    effects.map((_, i) => i + 1),
  );
  assert.ok(effects.length >= 4, JSON.stringify(effects));
  assert.ok(
    effects.every((e) => e.status === 'ok'),
    JSON.stringify(effects),
  );
  for (const l of log) {
    assert.ok(
      effects.some((e) => e.effect_key === l.effectKey) || l.name === 'grep',
      `${l.name} has an effect row`,
    );
  }
  const submitLog = log[3];
  assert.ok(submitLog);
  const submit = effects.find((e) => e.effect_key === submitLog.effectKey);
  assert.equal(submit?.ordinal, effects.length, 'the seal is the last effect');
});

test('grep across mounts includes a /reference edition mount (SOURCE DEFECT if failing: the read fence takes row locks in a read-only transaction)', async () => {
  const h = await openWorking(fx, {
    base: { 'lore/a.md': 'Alpha is the first star.' },
  });
  const reference = await newBaseCollection(fx.runtime, h.owner.userId, {
    'canon.md': 'Alpha canon: stars are old.',
  });
  const mission = await composeWriterMission(
    fx.runtime,
    { attemptId: h.attemptId, executorRef: h.executorRef },
    {
      loadContext: () =>
        Promise.resolve({
          userId: h.owner.userId,
          profileBody: 'p',
          missionContext: 'm',
          direction: 'd',
          atHand: [],
          references: [
            {
              alias: 'canon',
              edition: {
                collectionId: reference.collectionId,
                edition: reference.edition,
              },
              authorizeAlias: () => Promise.resolve(),
            },
          ],
        }),
      readBase: baseReader(h).readBase,
      seal: submitProposalOperation(sealContext(h, 'initialization')),
    },
  );
  const { ports, log } = scriptedPorts(mission, [
    proposals(
      toolCall('c1', 'read_file', { path: '/reference/canon/canon.md' }),
    ),
    proposals(toolCall('c2', 'grep', { pattern: 'Alpha' })),
    proposals(
      toolCall('c3', 'submit_proposal', {
        changes: [],
        privateRetain: [],
        releaseDrafts: [],
      }),
    ),
  ]);
  const outcome = await runWriterTurn(ports, mission, {
    turnId: 'turn',
    deadlineAt: Date.now() + 60_000,
  });
  assert.equal(outcome.code, 'ok', JSON.stringify([outcome, log]));
  const grepLog = log[1];
  assert.ok(grepLog);
  const paths = (
    grepLog.outcome as { output: { matches: { path: string }[] } }
  ).output.matches.map((m) => m.path);
  assert.ok(
    paths.some((p) => p.startsWith('/story/')),
    JSON.stringify(paths),
  );
  assert.ok(
    paths.some((p) => p.startsWith('/reference/canon/')),
    JSON.stringify(paths),
  );
});

/** The proposal is refused as correctable: nothing sealed, one recoverable effect, no receipt. */
async function assertRefused(
  h: Awaited<ReturnType<typeof openOpening>>,
  proposal: ReturnType<typeof openingProposal>,
  code: string,
  db?: Db,
): Promise<void> {
  const ctx = sealContext(h);
  const probe = sealInvocation();
  const refusal = await refusedWith(
    sealProposal(
      { ...ctx, db: db ?? ctx.db },
      proposal,
      probe.invocation,
      live,
    ),
  );
  assert.equal(refusal.code, code);
  assert.equal(refusal.refusal, 'recoverable');
  assert.deepEqual(probe.observed, [{ kind: 'known-no-effect', reason: code }]);
  assert.equal((await attemptRow(h)).status, 'running');
  assert.deepEqual(await sealFacts(h, probe.invocation.effectKey), {
    receipts: 0,
    effectStatus: 'recoverable',
  });
}

async function assertSeals(
  h: Awaited<ReturnType<typeof openOpening>>,
  proposal: ReturnType<typeof openingProposal>,
): Promise<void> {
  await sealProposal(
    sealContext(h),
    proposal,
    sealInvocation().invocation,
    live,
  );
  assert.equal((await attemptRow(h)).status, 'sealed');
}

const direct = (changes: string[] = []) =>
  openingProposal(
    { kind: 'direct', text: 'The passage.' },
    { changes: changes.map((path) => ({ path })) },
  );

test('a selection that would put two documents on one path is refused; the whole rename seals', async () => {
  const h = await openOpening(fx, admin, { base: { 'a.md': 'Original A' } });
  await h.mount().fs.moveFile('a.md', 'c.md');
  await h.mount().fs.writeFile('a.md', 'A new document at the old path.');
  // Selecting only the new document leaves the original still at a.md in the edition.
  await assertRefused(h, direct(['/story/a.md']), 'path-collision');
  await assertSeals(h, direct(['/story/c.md', '/story/a.md']));

  const swap = await openOpening(fx, admin, {
    base: { 'a.md': 'First', 'b.md': 'Second' },
  });
  await swap.mount().fs.moveFile('a.md', 't.md');
  await swap.mount().fs.moveFile('b.md', 'a.md');
  await swap.mount().fs.moveFile('t.md', 'b.md');
  await assertSeals(swap, direct(['/story/a.md', '/story/b.md']));
});

test('a direct passage whose publication path is taken is refused until that document is removed', async () => {
  // The opening is the second publication, so its direct passage is passages/0002.md.
  const taken = passagePathFor(2);
  const h = await openOpening(fx, admin, { base: { [taken]: 'In the way.' } });
  await assertRefused(h, direct(), 'path-collision');
  await h.mount().fs.deleteFile(taken);
  await assertSeals(
    h,
    openingProposal(
      { kind: 'direct', text: 'The passage.' },
      { changes: [{ removed: `/story/${taken}` }] },
    ),
  );
});

test('a path or body that publication refuses is refused at seal', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('bad:name.md', 'A colon is not publishable.');
  await assertRefused(h, direct(['/story/bad:name.md']), 'invalid-edition');
  await assertRefused(
    h,
    openingProposal({ kind: 'direct', text: 'a NUL \0 inside' }),
    'invalid-edition',
  );
  await assertRefused(
    h,
    openingProposal({ kind: 'direct', text: 'a lone \ud800 surrogate' }),
    'invalid-passage',
  );
  await assertSeals(h, direct());
});

test('a selection over the batch byte limit is refused; a smaller one seals', async () => {
  const h = await openOpening(fx, admin);
  const half = 'a'.repeat(MAX_BATCH_BYTES / 2 + 1);
  await h.mount().fs.writeFile('big.md', half);
  // Each part fits on its own; together with the direct passage they do not.
  await assertRefused(
    h,
    openingProposal(
      { kind: 'direct', text: half },
      { changes: [{ path: '/story/big.md' }] },
    ),
    'batch-too-large',
  );
  assert.equal(await contentRowCount(h, 'The passage.'), 0);
  await assertSeals(h, direct(['/story/big.md']));
});

test('a selection that changes between preflight and the seal transaction is selection-changed', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('s.md', 'checked body');
  const proposal = openingProposal({
    kind: 'selected-file',
    path: '/story/s.md',
  });
  const db = aroundSealTransaction(sealContext(h).db, {
    before: () => h.mount().fs.writeFile('s.md', 'a later body'),
  });
  await assertRefused(h, proposal, 'selection-changed', db);
  await assertSeals(h, proposal);
  const sealed = (await attemptRow(h))
    .sealed_proposal as unknown as SealedProposal;
  assert.equal(sealed.passage?.digest, digest('a later body'));
});

test('an effect key already used for another call cannot seal, and its receipt stands', async () => {
  const h = await openOpening(fx, admin);
  await h
    .mount('candidate', { effectKey: 'taken' })
    .fs.writeFile('s.md', 'a body');
  const probe = sealInvocation('taken', 'a different intent');
  await assert.rejects(
    sealProposal(sealContext(h), direct(), probe.invocation, live),
    LocalToolRefusal,
  );
  assert.equal((await attemptRow(h)).status, 'running');
  assert.deepEqual(await sealFacts(h, 'taken'), {
    receipts: 1,
    effectStatus: 'ok',
  });
});

test('a stalled preflight read is stopped by abort and by the preparation budget', async () => {
  const h = await openOpening(fx, admin);
  await h.mount().fs.writeFile('s.md', 'a body');
  const proposal = direct(['/story/s.md']);
  // Only the preflight reads story_play_content before the seal transaction gives up.
  const lock = 'lock table story_play_content in access exclusive mode';
  await whileLocked(lock, [], async () => {
    const abort = new AbortController();
    const probe = sealInvocation();
    const seal = sealProposal(
      sealContext(h),
      proposal,
      probe.invocation,
      abort.signal,
    );
    seal.catch(() => undefined);
    await waitForBlocked(fx, 1);
    abort.abort();
    // Settles while the lock is still held: the blocked statement was cancelled.
    await assertStoppedWithoutEffect(h, probe, seal);
  });
  await whileLocked(lock, [], async () => {
    const probe = sealInvocation();
    await assertStoppedWithoutEffect(
      h,
      probe,
      sealProposal(
        { ...sealContext(h), preparationBudgetMs: 500 },
        proposal,
        probe.invocation,
        live,
      ),
    );
  });
  await assertSeals(h, proposal);
});

test('abort during a lock wait or after the sealing write, or a passed deadline, rolls back with no effect', async () => {
  const h = await openOpening(fx, admin);
  const text = 'A passage that must not survive a stopped seal.';
  const proposal = openingProposal({ kind: 'direct', text });

  // While the seal transaction waits for the working set.
  const waiting = new AbortController();
  const queued = sealInvocation();
  await whileLocked(
    'select 1 from working_set where id = $1 for update',
    [h.setId],
    async (release) => {
      const seal = sealProposal(
        sealContext(h),
        proposal,
        queued.invocation,
        waiting.signal,
      );
      seal.catch(() => undefined);
      await waitForBlocked(fx, 1);
      waiting.abort();
      await release();
      await assertStoppedWithoutEffect(h, queued, seal);
    },
  );

  // As the attempt is marked sealed: content is already written and must roll back.
  const late = new AbortController();
  const writing = sealInvocation();
  const ctx = sealContext(h);
  const db = aroundSealTransaction(ctx.db, {
    start: (tx) => {
      const update = tx.update.bind(tx);
      tx.update = ((table: Parameters<typeof update>[0]) => {
        late.abort();
        return update(table);
      }) as typeof tx.update;
    },
  });
  await assertStoppedWithoutEffect(
    h,
    writing,
    sealProposal({ ...ctx, db }, proposal, writing.invocation, late.signal),
  );

  const expired = sealInvocation();
  await assertStoppedWithoutEffect(
    h,
    expired,
    sealProposal(
      { ...sealContext(h), deadline: new Date(Date.now() - 1_000) },
      proposal,
      expired.invocation,
      live,
    ),
  );
  assert.equal(await contentRowCount(h, text), 0);
  await assertSeals(h, proposal);
});

test('after COMMIT, an abort changes nothing and a lost acknowledgement is unknown, never known-no-effect', async () => {
  const aborted = await openOpening(fx, admin);
  const abort = new AbortController();
  const applied = sealInvocation();
  const ctx = sealContext(aborted);
  await sealProposal(
    {
      ...ctx,
      db: aroundSealTransaction(ctx.db, {
        committed: () => {
          abort.abort();
        },
      }),
    },
    direct(),
    applied.invocation,
    abort.signal,
  );
  assert.deepEqual(applied.observed, [{ kind: 'known-applied' }]);
  assert.equal((await attemptRow(aborted)).status, 'sealed');

  const h = await openOpening(fx, admin);
  const probe = sealInvocation('seal-ack-lost', 'submit');
  const lostCtx = sealContext(h);
  const db = aroundSealTransaction(lostCtx.db, {
    committed: () => {
      throw new Error('connection lost');
    },
  });
  await assert.rejects(
    sealProposal({ ...lostCtx, db }, direct(), probe.invocation, live),
    /connection lost/,
  );
  assert.deepEqual(probe.observed, []);
  assert.equal((await attemptRow(h)).status, 'sealed');
  assert.deepEqual(await sealFacts(h, 'seal-ack-lost'), {
    receipts: 1,
    effectStatus: 'ok',
  });
  const resolved = await resolveWorkingEffect(fx.runtime, {
    attemptId: h.attemptId,
    executorRef: h.executorRef,
    userId: h.owner.userId,
    effectKey: 'seal-ack-lost',
    intentSha256: sha256('submit'),
  });
  assert.equal(resolved.kind, 'stored');
});
