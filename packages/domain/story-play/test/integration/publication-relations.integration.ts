// WVW-08 T06b part 1 native suite: publication relation integrity, runtime privileges and the
// opening-start / decision admission. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Publications here are inserted as the migrator (the publication bodies are not under test).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  insertAdmission,
  insertAttempt,
  insertPublication,
  launched,
  seedFoundation,
  seedPassage,
  digestOf,
  type Seeded,
  type SeededPassage,
} from '../fixtures/publication.js';
import { admit, alice, bounded, key } from '../fixtures/rows.js';

let fx: StoryPlayFixture;
let c: Client;

before(async () => {
  fx = await provision();
  c = new Client({ connectionString: fx.migratorUrl });
  await c.connect();
});
after(async () => {
  await c?.end().catch(() => undefined);
  await fx?.cleanup();
});

const rows = async (text: string, params: unknown[] = []) =>
  (await c.query(text, params)).rows;

/** Asserts the statement fails on exactly the named constraint. */
const violates = (
  client: Client,
  constraint: string,
  text: string,
  params: unknown[] = [],
) =>
  assert.rejects(client.query(text, params), (e: { constraint?: string }) => {
    assert.equal(e.constraint, constraint);
    return true;
  });

const openingStartCommand = (storyId: string) => ({
  kind: 'opening-start' as const,
  actor: alice,
  commandKey: key(),
  storyId,
  terms: {},
  texts: {},
});
const decisionCommand = (
  storyId: string,
  expectedPublicationId: string,
  optionOrdinal: number,
  extra: Record<string, unknown> = {},
) => ({
  kind: 'decision' as const,
  actor: alice,
  commandKey: key(),
  storyId,
  expectedPublicationId,
  optionOrdinal,
  terms: {},
  texts: {},
  ...extra,
});

async function startOpening(s: Seeded) {
  const r = await admit(fx.runtime, openingStartCommand(s.storyId));
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  if (r.kind !== 'admitted') throw new Error('unreachable');
  return { admissionId: r.admissionId, attemptId: r.attemptId };
}
const passageStory = () => seedPassage(fx, c, startOpening);

// ---------------------------------------------------------------------------------------
// Relation integrity
// ---------------------------------------------------------------------------------------

test('a publication whose sequence is not base_sequence + 1 is refused by the admission slot FK', async () => {
  const s = await seedFoundation(fx, c);
  const o = await startOpening(s); // base 1 -> slot sequence 2
  const bad = {
    storyId: s.storyId,
    admissionId: o.admissionId,
    attemptId: o.attemptId,
    kind: 'passage' as const,
    priorId: s.foundationId,
  };
  await assert.rejects(
    insertPublication(c, { ...bad, sequence: 3 }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_admission_slot_fkey');
      return true;
    },
  );
  const id = await insertPublication(c, { ...bad, sequence: 2 });
  assert.ok(id);
});

test('an admission of another story is refused by the admission slot FK', async () => {
  const a = await launched(fx);
  const b = await launched(fx);
  await assert.rejects(
    insertPublication(c, {
      storyId: a.storyId,
      admissionId: b.admissionId,
      attemptId: b.attemptId,
      sequence: 1,
      kind: 'foundation',
    }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_admission_slot_fkey');
      return true;
    },
  );
  await insertPublication(c, {
    storyId: a.storyId,
    admissionId: a.admissionId,
    attemptId: a.attemptId,
    sequence: 1,
    kind: 'foundation',
  });
});

test('the base FK accepts an opening over a foundation and a continuation over a passage, and refuses the crossed kinds', async () => {
  // Opening over a passage base: refused; continuation over that passage: accepted.
  const p = await passageStory();
  await violates(
    c,
    'story_play_admission_base_fkey',
    `insert into story_play_admission
       (id, story_id, purpose, base_sequence, base_kind, member_id, configuration_revision, intent)
     select $1, story_id, 'opening', 2, 'foundation', member_id, configuration_revision, intent
       from story_play_admission where id = $2`,
    [randomUUID(), p.admissionId],
  );
  await insertAdmission(c, p.admissionId, {
    purpose: 'continuation',
    baseSequence: 2,
    baseKind: 'passage',
    chosen: 0,
  });

  // Continuation over a foundation base: refused; opening over it: accepted.
  const f = await seedFoundation(fx, c);
  await violates(
    c,
    'story_play_admission_base_fkey',
    `insert into story_play_admission
       (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent)
     select $1, story_id, 'continuation', 1, 'passage', 0, member_id, configuration_revision, intent
       from story_play_admission where id = $2`,
    [randomUUID(), f.admissionId],
  );
  await insertAdmission(c, f.admissionId, {
    purpose: 'opening',
    baseSequence: 1,
    baseKind: 'foundation',
  });
});

test('an attempt from another admission is refused by the attempt FK', async () => {
  const a = await launched(fx);
  const b = await launched(fx);
  await assert.rejects(
    insertPublication(c, {
      storyId: a.storyId,
      admissionId: a.admissionId,
      attemptId: b.attemptId,
      sequence: 1,
      kind: 'foundation',
    }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_attempt_fkey');
      return true;
    },
  );
  await insertPublication(c, {
    storyId: a.storyId,
    admissionId: a.admissionId,
    attemptId: a.attemptId,
    sequence: 1,
    kind: 'foundation',
  });
});

test('a foundation with an ordinal or intentions is refused; an authored publication with an attempt is refused', async () => {
  const ref = async () => {
    const l = await launched(fx);
    return {
      storyId: l.storyId,
      admissionId: l.admissionId,
      attemptId: l.attemptId,
      sequence: 1,
      kind: 'foundation' as const,
    };
  };
  const refused = async (
    row: Parameters<typeof insertPublication>[1],
    constraint: string,
  ) =>
    assert.rejects(insertPublication(c, row), (e: { constraint?: string }) => {
      assert.equal(e.constraint, constraint);
      return true;
    });
  await refused(
    { ...(await ref()), passageOrdinal: 1 },
    'story_publication_foundation_passage_check',
  );
  await refused(
    { ...(await ref()), offered: ['one'] },
    'story_publication_foundation_passage_check',
  );
  await refused(
    { ...(await ref()), documentId: randomUUID() },
    'story_publication_foundation_passage_check',
  );
  // Authored with an attempt (release columns present, so only the provenance/attempt pairing is wrong).
  await refused(
    { ...(await ref()), provenance: 'authored' },
    'story_publication_attempt_provenance_check',
  );
  // Generated without an attempt.
  await refused(
    { ...(await ref()), attemptId: null },
    'story_publication_attempt_provenance_check',
  );
  // A passage without its ordinal and document.
  await refused(
    {
      ...(await ref()),
      kind: 'passage',
      passageOrdinal: null,
      documentId: null,
      versionId: null,
      offered: null,
    },
    'story_publication_foundation_passage_check',
  );
  // Positive control: a clean foundation.
  const ok = await ref();
  await insertPublication(c, ok);
});

test('the composite FK refuses a foundation on an opening admission, a passage on an initialization admission and a generated publication on a prepared-opening admission', async () => {
  const s = await seedFoundation(fx, c);
  const o = await startOpening(s);
  // Foundation on the opening admission (sequence 2 slot is a passage).
  await assert.rejects(
    insertPublication(c, {
      storyId: s.storyId,
      admissionId: o.admissionId,
      attemptId: o.attemptId,
      sequence: 2,
      kind: 'foundation',
      priorId: s.foundationId,
    }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_admission_slot_fkey');
      return true;
    },
  );

  // Passage on an initialization admission.
  const l = await launched(fx);
  await assert.rejects(
    insertPublication(c, {
      storyId: l.storyId,
      admissionId: l.admissionId,
      attemptId: l.attemptId,
      sequence: 1,
      kind: 'passage',
    }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_admission_slot_fkey');
      return true;
    },
  );

  // Generated on a prepared-opening admission (an attempt row is added so only the slot FK can fail).
  const prep = await launched(fx, {
    purpose: 'prepared-opening',
    openingPolicy: undefined,
  });
  assert.equal(prep.attemptId, null);
  const attemptId = await insertAttempt(c, prep.admissionId);
  await assert.rejects(
    insertPublication(c, {
      storyId: prep.storyId,
      admissionId: prep.admissionId,
      attemptId,
      sequence: 1,
      kind: 'passage',
      provenance: 'generated',
    }),
    (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_admission_slot_fkey');
      return true;
    },
  );
  // Controls: authored passage without an attempt on a prepared-opening admission is accepted.
  const prep2 = await launched(fx, {
    purpose: 'prepared-opening',
    openingPolicy: undefined,
  });
  await insertPublication(c, {
    storyId: prep2.storyId,
    admissionId: prep2.admissionId,
    attemptId: null,
    sequence: 1,
    kind: 'passage',
    provenance: 'authored',
  });
});

test('a duplicate passage_ordinal in one story is refused; foundations (null ordinal) do not collide', async () => {
  const p = await passageStory();
  const d = await admit(fx.runtime, decisionCommand(p.storyId, p.passageId, 0));
  assert.equal(d.kind, 'admitted', JSON.stringify(d));
  if (d.kind !== 'admitted') throw new Error('unreachable');
  const next = {
    storyId: p.storyId,
    admissionId: d.admissionId,
    attemptId: d.attemptId,
    sequence: 3,
    kind: 'passage' as const,
    priorId: p.passageId,
  };
  await assert.rejects(
    insertPublication(c, { ...next, passageOrdinal: 1 }),
    (e: { constraint?: string }) => {
      assert.equal(
        e.constraint,
        'story_publication_story_id_passage_ordinal_key',
      );
      return true;
    },
  );
  await insertPublication(c, { ...next, passageOrdinal: 2 });
});

test('at-hand ordinals 0..19 are accepted and 20 or -1 refused; document roles are checked', async () => {
  const f = await seedFoundation(fx, c);
  const atHand = (ordinal: number) =>
    c.query(
      `insert into story_publication_at_hand (publication_id, ordinal, scope, document_id, version_id)
       values ($1, $2, 'story', $3, $4)`,
      [f.foundationId, ordinal, randomUUID(), randomUUID()],
    );
  await atHand(0);
  await atHand(19);
  for (const bad of [20, 21, -1])
    await assert.rejects(atHand(bad), (e: { constraint?: string }) => {
      assert.equal(e.constraint, 'story_publication_at_hand_ordinal_check');
      return true;
    });
  const doc = (role: string) =>
    c.query(
      `insert into story_publication_document (publication_id, document_id, version_id, role) values ($1, $2, $3, $4)`,
      [f.foundationId, randomUUID(), randomUUID(), role],
    );
  await doc('supporting');
  await assert.rejects(doc('other'), (e: { constraint?: string }) => {
    assert.equal(e.constraint, 'story_publication_document_role_check');
    return true;
  });
});

test('the admission publication columns are STORED generated columns and cannot be written', async () => {
  const gen = await rows(
    `select attname, attgenerated from pg_attribute
      where attrelid = 'story_play_admission'::regclass
        and attname in ('publication_sequence', 'publication_kind', 'publication_provenance')
      order by attname`,
  );
  assert.deepEqual(gen, [
    { attname: 'publication_kind', attgenerated: 's' },
    { attname: 'publication_provenance', attgenerated: 's' },
    { attname: 'publication_sequence', attgenerated: 's' },
  ]);
  const l = await launched(fx);
  await assert.rejects(
    c.query(
      'update story_play_admission set publication_sequence = 9 where id = $1',
      [l.admissionId],
    ),
    (e: { code?: string }) => {
      assert.equal(e.code, '428C9'); // generated_always
      return true;
    },
  );
});

// ---------------------------------------------------------------------------------------
// Runtime privileges on the four new relations
// ---------------------------------------------------------------------------------------

test('game_runtime may insert but not update or delete publications, documents and at-hand rows; it may update only released_at_sequence of a retained draft', async () => {
  const f = await seedFoundation(fx, c);
  await c.query(
    `insert into story_publication_document (publication_id, document_id, version_id, role) values ($1, $2, $3, 'supporting')`,
    [f.foundationId, randomUUID(), randomUUID()],
  );
  await c.query(
    `insert into story_publication_at_hand (publication_id, ordinal, scope, document_id, version_id) values ($1, 0, 'story', $2, $3)`,
    [f.foundationId, randomUUID(), randomUUID()],
  );
  const digest = digestOf('draft body');
  await c.query(
    `insert into story_play_content (story_id, digest, media_type, byte_length, encoding, depth, chain_bytes, payload, class)
     values ($1, $2, 'text/markdown', 10, 'raw', 0, 10, 'x', 'authoritative')`,
    [f.storyId, digest],
  );

  const rt = new Client({ connectionString: fx.runtimeUrl });
  await rt.connect();
  try {
    const denied = (text: string, params: unknown[]) =>
      assert.rejects(rt.query(text, params), (e: { code?: string }) => {
        assert.equal(e.code, '42501', text);
        return true;
      });
    await denied(
      'update story_publication set collection_edition = 2 where id = $1',
      [f.foundationId],
    );
    await denied('delete from story_publication where id = $1', [
      f.foundationId,
    ]);
    await denied(
      'update story_publication_document set role = $2 where publication_id = $1',
      [f.foundationId, 'passage'],
    );
    await denied(
      'delete from story_publication_document where publication_id = $1',
      [f.foundationId],
    );
    await denied(
      'update story_publication_at_hand set scope = $2 where publication_id = $1',
      [f.foundationId, 'x'],
    );
    await denied(
      'delete from story_publication_at_hand where publication_id = $1',
      [f.foundationId],
    );

    // Runtime can read and insert (control), including a retained draft.
    const draftId = randomUUID();
    await rt.query(
      `insert into story_retained_draft (id, story_id, path, content_digest, created_at_sequence) values ($1, $2, 'a.md', $3, 1)`,
      [draftId, f.storyId, digest],
    );
    await denied('delete from story_retained_draft where id = $1', [draftId]);
    await denied('update story_retained_draft set path = $2 where id = $1', [
      draftId,
      'b.md',
    ]);
    await denied(
      'update story_retained_draft set content_digest = $2 where id = $1',
      [draftId, digest],
    );
    await denied(
      'update story_retained_draft set created_at_sequence = 5 where id = $1',
      [draftId],
    );
    const released = await rt.query(
      'update story_retained_draft set released_at_sequence = 2 where id = $1',
      [draftId],
    );
    assert.equal(released.rowCount, 1);
    // The released-after-created check still holds.
    await assert.rejects(
      rt.query(
        'update story_retained_draft set released_at_sequence = 0 where id = $1',
        [draftId],
      ),
      (e: { constraint?: string }) => {
        assert.equal(e.constraint, 'story_retained_draft_released_check');
        return true;
      },
    );
  } finally {
    await rt.end();
  }
});

// ---------------------------------------------------------------------------------------
// Admission (T04b) against fixture-built publications
// ---------------------------------------------------------------------------------------

test('opening-start under hold is admitted over the foundation with a foundation base kind and its first attempt', async () => {
  const s = await seedFoundation(fx, c, { openingPolicy: 'hold' });
  const o = await startOpening(s);
  const [adm] = await rows(
    `select purpose, base_sequence, base_kind, publication_sequence, publication_kind, publication_provenance
       from story_play_admission where id = $1`,
    [o.admissionId],
  );
  assert.deepEqual(adm, {
    purpose: 'opening',
    base_sequence: 1,
    base_kind: 'foundation',
    publication_sequence: 2,
    publication_kind: 'passage',
    publication_provenance: 'generated',
  });
  assert.ok(o.attemptId);
});

test('opening-start under continue with no block is refused; with a block it is admitted', async () => {
  const s = await seedFoundation(fx, c, { openingPolicy: 'continue' });
  const before = await rows(
    'select count(*)::int as n from story_play_admission where story_id = $1',
    [s.storyId],
  );
  assert.deepEqual(await admit(fx.runtime, openingStartCommand(s.storyId)), {
    kind: 'refused',
    reason: 'opening-not-held',
  });
  assert.deepEqual(
    await rows(
      'select count(*)::int as n from story_play_admission where story_id = $1',
      [s.storyId],
    ),
    before,
  );
  // The block is recorded on the initialization admission by the funding/consent path; set here as the migrator.
  await c.query(
    `update story_play_admission set opening_block = 'funding_unavailable' where id = $1`,
    [s.admissionId],
  );
  const r = await admit(fx.runtime, openingStartCommand(s.storyId));
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
});

test('a decision with a stale expectedPublicationId is refused and writes nothing', async () => {
  const p = await passageStory();
  const before = (
    await rows(
      'select count(*)::int as n from story_play_admission where story_id = $1',
      [p.storyId],
    )
  )[0].n;
  assert.deepEqual(
    await admit(fx.runtime, decisionCommand(p.storyId, randomUUID(), 0)),
    { kind: 'refused', reason: 'stale-head' },
  );
  assert.deepEqual(
    await admit(fx.runtime, decisionCommand(p.storyId, p.foundationId, 0)),
    { kind: 'refused', reason: 'stale-head' },
  );
  assert.equal(
    (
      await rows(
        'select count(*)::int as n from story_play_admission where story_id = $1',
        [p.storyId],
      )
    )[0].n,
    before,
  );
});

test('a decision whose option is outside offered_intentions is refused; the last offered option is admitted over the passage base', async () => {
  const p = await passageStory(); // three offered intentions
  for (const bad of [3, 4, 99])
    assert.deepEqual(
      await admit(fx.runtime, decisionCommand(p.storyId, p.passageId, bad)),
      { kind: 'refused', reason: 'option-not-offered' },
    );
  const r = await admit(fx.runtime, decisionCommand(p.storyId, p.passageId, 2));
  assert.equal(r.kind, 'admitted', JSON.stringify(r));
  if (r.kind !== 'admitted') throw new Error('unreachable');
  const [adm] = await rows(
    `select purpose, base_sequence, base_kind, chosen_option_ordinal, publication_sequence, publication_kind
       from story_play_admission where id = $1`,
    [r.admissionId],
  );
  assert.deepEqual(adm, {
    purpose: 'continuation',
    base_sequence: 2,
    base_kind: 'passage',
    chosen_option_ordinal: 2,
    publication_sequence: 3,
    publication_kind: 'passage',
  });
});

test('two concurrent identical decisions admit once and the loser replays', async () => {
  for (let round = 0; round < 3; round++) {
    const p = await passageStory();
    const cmd = decisionCommand(p.storyId, p.passageId, 1);
    const results = await bounded(
      Promise.all([admit(fx.runtime, cmd), admit(fx.runtime, cmd)]),
    );
    assert.deepEqual(results.map((r) => r.kind).sort(), [
      'admitted',
      'replayed',
    ]);
    const [w] = results.filter((r) => r.kind === 'admitted');
    const [l] = results.filter((r) => r.kind === 'replayed');
    assert.equal(
      (l as { admissionId: string }).admissionId,
      (w as { admissionId: string }).admissionId,
    );
    assert.equal(
      (
        await rows(
          'select count(*)::int as n from story_play_admission where story_id = $1 and base_sequence = 2',
          [p.storyId],
        )
      )[0].n,
      1,
    );
  }
});

test('two different decisions racing one head admit one; the other is slot-taken or an operation conflict, never a constraint error', async () => {
  for (let round = 0; round < 4; round++) {
    const p = await passageStory();
    // Different keys and options; and, in the second half of the rounds, one shared key with different options.
    const sharedKey = key();
    const a = decisionCommand(
      p.storyId,
      p.passageId,
      0,
      round >= 2 ? { commandKey: sharedKey } : {},
    );
    const b = decisionCommand(
      p.storyId,
      p.passageId,
      1,
      round >= 2 ? { commandKey: sharedKey } : {},
    );
    const settled = await bounded(
      Promise.allSettled([admit(fx.runtime, a), admit(fx.runtime, b)]),
    );
    for (const s of settled)
      assert.equal(
        s.status,
        'fulfilled',
        s.status === 'rejected' ? String(s.reason) : '',
      );
    const values = settled.map(
      (s) =>
        (s as PromiseFulfilledResult<Awaited<ReturnType<typeof admit>>>).value,
    );
    const admittedCount = values.filter((v) => v.kind === 'admitted').length;
    assert.equal(admittedCount, 1, JSON.stringify(values));
    const loser = values.find((v) => v.kind !== 'admitted')!;
    const expected =
      round >= 2
        ? { kind: 'operation-conflict' }
        : { kind: 'refused', reason: 'slot-taken' };
    assert.deepEqual(loser, expected);
    assert.equal(
      (
        await rows(
          'select count(*)::int as n from story_play_admission where story_id = $1 and base_sequence = 2',
          [p.storyId],
        )
      )[0].n,
      1,
    );
  }
});

test('the migrator-only fixtures are the only raw writers: runtime-created admissions carry the base kind the base FK needs', async () => {
  // Cross-check on every admitted opening/continuation in this database: its base resolves to a publication of that kind.
  const orphans = await rows(
    `select a.id from story_play_admission a
      where a.base_kind is not null
        and not exists (select 1 from story_publication p
                         where p.story_id = a.story_id and p.sequence = a.base_sequence and p.kind = a.base_kind)`,
  );
  assert.deepEqual(orphans, []);
});
