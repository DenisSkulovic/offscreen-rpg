// Specification: asking for an illustration of a passage, SP-208 to SP-213 (VERIFICATION.md, Integration).
// The workflow is tested in the durable specification; the image read and erasure (SP-217, SP-218) are here too.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  ILLUSTRATION_UNIT_PRICE_MICROUSD,
  illustrationGenerator,
  provision,
  type Harness,
  type Participant,
} from '../harness.js';
import { isRefusal, type Result } from '../target.js';
import { drainDisposals } from '../../../src/illustrations/disposal.js';
import { DISPOSAL_BUDGET_MS } from '../../../src/illustrations/policy.js';

const QUOTE = String(ILLUSTRATION_UNIT_PRICE_MICROUSD);

let h: Harness;
before(async () => {
  h = await provision({ illustrations: true });
});
after(async () => {
  await h.cleanup();
});

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

const ask = (
  actor: Participant,
  storyId: string,
  passage = 1,
  maximum = QUOTE,
) => h.play.requestIllustration(actor, { storyId, passage, maximum });

async function story(passages = 1) {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, passages);
  return { owner, storyId };
}

const count = async (sql: string, params: unknown[]) =>
  Number((await h.rows<{ n: string }>(sql, params))[0]?.n);

describe('SP-208 to SP-213 illustrations', () => {
  it('SP-212 an admitted request opens one image operation capped at the quote and starts the workflow once', async () => {
    const { owner, storyId } = await story();
    const asked = granted(await ask(owner, storyId));
    assert.equal(asked.replayed, false);
    assert.deepEqual(h.illustrationsStarted.slice(-1), [asked.illustrationId]);
    const rows = await h.rows(
      `select al.source, al.provider, al.item, al.cap_microusd::text, o.max_attempts, o.purpose,
              i.state, i.submission, i.actor_id
         from story_illustration i
         join usage_operation o on o.id = i.operation_id
         join usage_allocation al on al.operation_id = o.id
        where i.id = $1`,
      [asked.illustrationId],
    );
    assert.deepEqual(rows, [
      {
        source: 'image',
        provider: 'scripted',
        item: 'e2e/image',
        cap_microusd: QUOTE,
        max_attempts: 1,
        purpose: 'story-illustration',
        state: 'pending',
        submission: 'unsent',
        actor_id: owner.userId,
      },
    ]);
  });

  it('SP-209 a second request returns the live illustration and opens nothing', async () => {
    const { owner, storyId } = await story();
    const first = granted(await ask(owner, storyId));
    const started = h.illustrationsStarted.length;
    const second = granted(await ask(owner, storyId));
    assert.deepEqual(second, {
      illustrationId: first.illustrationId,
      replayed: true,
    });
    assert.equal(h.illustrationsStarted.length, started);
    assert.equal(
      await count(
        `select count(*) n from usage_operation where story_id = $1 and purpose = 'story-illustration'`,
        [storyId],
      ),
      1,
    );
  });

  it('SP-208 a non-participant and a reader without play capability are answered not_found', async () => {
    const { owner, storyId } = await story();
    const stranger = await h.participant();
    const reader = await h.addMember(storyId, owner, ['read']);
    assert.deepEqual(await ask(stranger, storyId), { refused: 'not_found' });
    assert.deepEqual(await ask(reader, storyId), { refused: 'not_found' });
    assert.deepEqual(await ask(owner, randomUUID()), { refused: 'not_found' });
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1`,
        [storyId],
      ),
      0,
    );
  });

  it('SP-208 a passage that is not published is answered not_found, and a malformed request invalid_input', async () => {
    const { owner, storyId } = await story();
    assert.deepEqual(await ask(owner, storyId, 2), { refused: 'not_found' });
    assert.deepEqual(
      await h.play.requestIllustration(owner, { storyId, passage: 0 }),
      { refused: 'invalid_input' },
    );
  });

  it('SP-210 a maximum other than the quote is refused with the current one', async () => {
    const { owner, storyId } = await story();
    assert.deepEqual(await ask(owner, storyId, 1, '1'), {
      refused: 'maximum_changed',
      maximum: QUOTE,
    });
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1`,
        [storyId],
      ),
      0,
    );
  });

  it('SP-208 an erased story is answered not_found', async () => {
    const { owner, storyId } = await story();
    await h.play.eraseStory(storyId);
    assert.deepEqual(await ask(owner, storyId), { refused: 'not_found' });
  });

  it('SP-213 the passage shows the offer, then pending; a reader sees no offer', async () => {
    const { owner, storyId } = await story();
    const reader = await h.addMember(storyId, owner, ['read']);
    const offered = granted(await h.play.readPassage(owner, storyId, 1));
    assert.deepEqual(offered.illustration, { state: 'none', maximum: QUOTE });
    assert.equal(
      granted(await h.play.readPassage(reader, storyId, 1)).illustration,
      undefined,
    );
    granted(await ask(owner, storyId));
    for (const actor of [owner, reader]) {
      assert.deepEqual(
        granted(await h.play.readPassage(actor, storyId, 1)).illustration,
        { state: 'pending' },
      );
    }
    const view = granted(await h.play.readStory(owner, storyId));
    assert.deepEqual(view.passage?.illustration, { state: 'pending' });
  });
});

const IMAGE = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
const storage = () => {
  const given = h.internals.config.illustrations?.storage;
  assert.ok(given !== undefined);
  return given;
};
const read = (actor: Participant, storyId: string, passage = 1) =>
  h.play.readIllustration(actor, { storyId, passage });

/** The passage's illustration as the workflow's last step leaves it: stored and `shown`. */
async function shown(owner: Participant, storyId: string, passage = 1) {
  const { illustrationId } = granted(await ask(owner, storyId, passage));
  const key = `illustrations/${illustrationId}`;
  await storage().putIfAbsent(key, IMAGE, 'image/png');
  await h.exec(
    `update story_illustration
        set state = 'shown', request_id = 'req-shown', object_key = $2, content_type = 'image/png', width = 1024, height = 768,
            byte_size = $3, image_sha256 = $4
      where id = $1`,
    [
      illustrationId,
      key,
      IMAGE.byteLength,
      createHash('sha256').update(IMAGE).digest('hex'),
    ],
  );
  return { illustrationId, key };
}

describe('SP-217 reading the stored image', () => {
  it('a reader gets the stored bytes and content type of a shown illustration', async () => {
    const { owner, storyId } = await story();
    await shown(owner, storyId);
    const reader = await h.addMember(storyId, owner, ['read']);
    for (const actor of [owner, reader]) {
      const image = granted(await read(actor, storyId));
      assert.deepEqual(image.bytes, IMAGE);
      assert.equal(image.contentType, 'image/png');
    }
  });

  it('a pending, failed, other-passage, missing, malformed and unconfigured read answers not_found', async () => {
    const { owner, storyId } = await story(2);
    const { illustrationId } = granted(await ask(owner, storyId));
    assert.deepEqual(await read(owner, storyId), { refused: 'not_found' });
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'x' where id = $1`,
      [illustrationId],
    );
    assert.deepEqual(await read(owner, storyId), { refused: 'not_found' });
    await shown(owner, storyId, 1);
    assert.deepEqual(await read(owner, storyId, 2), { refused: 'not_found' });
    assert.deepEqual(await read(owner, randomUUID()), { refused: 'not_found' });
    assert.deepEqual(
      await h.play.readIllustration(owner, { storyId: 'x', passage: 1 }),
      { refused: 'not_found' },
    );
  });

  it('a non-member and a removed member answer not_found', async () => {
    const { owner, storyId } = await story();
    await shown(owner, storyId);
    const stranger = await h.participant();
    const member = await h.addMember(storyId, owner, ['read']);
    granted(await read(member, storyId));
    await h.removeMember(storyId, owner, member);
    assert.deepEqual(await read(stranger, storyId), { refused: 'not_found' });
    assert.deepEqual(await read(member, storyId), { refused: 'not_found' });
  });

  it('bytes that do not match the recorded digest answer not_found', async () => {
    const { owner, storyId } = await story();
    const { illustrationId } = await shown(owner, storyId);
    await h.exec(
      `update story_illustration set image_sha256 = $2 where id = $1`,
      [illustrationId, '0'.repeat(64)],
    );
    const log = console.error;
    console.error = () => undefined;
    try {
      assert.deepEqual(await read(owner, storyId), { refused: 'not_found' });
    } finally {
      console.error = log;
    }
  });
});

describe('SP-218 erasure of illustrations', () => {
  it('SP-218 erasing the story deletes shown and failed records, answers the read not_found and queues the image and job for disposal', async () => {
    const { owner, storyId } = await story(2);
    const { illustrationId: failed } = granted(await ask(owner, storyId, 2));
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'x' where id = $1`,
      [failed],
    );
    const { key } = await shown(owner, storyId, 1);
    await h.play.eraseStory(storyId);
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1`,
        [storyId],
      ),
      0,
    );
    assert.deepEqual(await read(owner, storyId), { refused: 'not_found' });
    // The bytes stay until the recovery pass works the queue, which names the image by its id.
    assert.deepEqual(await storage().get(key, 1 << 20), IMAGE);
    const queued = await h.rows<{ id: string }>(
      `select id from story_illustration_disposal where id = $1`,
      [key.replace('illustrations/', '')],
    );
    assert.equal(queued.length, 1);
  });

  it("SP-218 SP-222 erasing queues each deleted record's image and job in the same transaction, holding nothing of the story", async () => {
    const { owner, storyId } = await story(2);
    const { illustrationId: submitted } = granted(await ask(owner, storyId, 2));
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'x', request_id = 'req-1' where id = $1`,
      [submitted],
    );
    const { illustrationId: unsent } = granted(await ask(owner, storyId, 1));
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'x' where id = $1`,
      [unsent],
    );
    await h.play.eraseStory(storyId);
    const queued = await h.rows<{
      id: string;
      request_id: string;
      mode: string;
    }>(
      `select id, request_id, mode from story_illustration_disposal
        where id in ($1, $2)`,
      [submitted, unsent],
    );
    assert.deepEqual(queued, [
      {
        id: submitted,
        request_id: 'req-1',
        mode: 'scripted',
      },
    ]);
    const columns = await h.rows<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_name = 'story_illustration_disposal' order by column_name`,
    );
    assert.deepEqual(
      columns.map((c) => c.column_name),
      ['attempted_at', 'created_at', 'id', 'mode', 'request_id'],
    );
  });

  it('a pending record stays for its job to end, which deletes it (SP-216)', async () => {
    const { owner, storyId } = await story();
    granted(await ask(owner, storyId));
    await h.play.eraseStory(storyId);
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1 and state = 'pending'`,
        [storyId],
      ),
      1,
    );
  });
});

describe('SP-218 the order of disposal', () => {
  it('SP-116 SP-165 SP-218 a disposal that keeps failing never holds back a newer one: the longest waiting since its last attempt goes first', async () => {
    await h.exec('delete from story_illustration_disposal');
    const ids = [1, 2, 3].map(
      (n) => `00000000-0000-4000-8000-00000000010${String(n)}`,
    );
    for (const [i, id] of ids.entries()) {
      await h.exec(
        `insert into story_illustration_disposal (id, request_id, mode, created_at)
         values ($1, $2, 'scripted', now() - make_interval(secs => $3::int))`,
        [id, `req-${String(i)}`, 100 - i],
      );
    }
    const failing = new Set(['req-0', 'req-1']);
    const disposed: string[] = [];
    const base = h.internals.config.illustrations;
    assert.ok(base !== undefined);
    const illustrations = {
      ...base,
      generators: {
        scripted: {
          ...illustrationGenerator(),
          dispose: (requestId: string) => {
            disposed.push(requestId);
            return Promise.resolve(
              failing.has(requestId)
                ? ({ kind: 'unavailable', reason: 'http_status' } as const)
                : ({ kind: 'disposed' } as const),
            );
          },
        },
      },
    };
    const pass = () =>
      drainDisposals(
        h.internals.config.db,
        illustrations,
        { rows: 2, budgetMs: DISPOSAL_BUDGET_MS },
        new AbortController().signal,
      );
    const log = console.error;
    console.error = () => undefined;
    try {
      await pass();
      assert.deepEqual(disposed, ['req-0', 'req-1']);
      await pass();
    } finally {
      console.error = log;
    }
    assert.deepEqual(disposed.slice(2), ['req-2', 'req-0']);
    const left = await h.rows<{ id: string }>(
      'select id from story_illustration_disposal where id = any($1) order by id',
      [ids],
    );
    assert.deepEqual(
      left.map((r) => r.id),
      ids.slice(0, 2),
    );
  });
});

describe('SP-219 the illustration record', () => {
  it('SP-219 holds only the record facts, no prompt or passage text', async () => {
    const columns = await h.rows<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_name = 'story_illustration' order by column_name`,
    );
    assert.deepEqual(
      columns.map((c) => c.column_name),
      [
        'actor_id',
        'byte_size',
        'content_type',
        'created_at',
        'failure',
        'height',
        'id',
        'image_sha256',
        'object_key',
        'operation_id',
        'passage_number',
        'request_id',
        'state',
        'story_id',
        'submission',
        'updated_at',
        'width',
      ],
    );
  });

  it("SP-219 the database keeps one live record per passage and refuses another story's passage", async () => {
    const { owner, storyId } = await story();
    const first = granted(await ask(owner, storyId));
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'test' where id = $1`,
      [first.illustrationId],
    );
    granted(await ask(owner, storyId));
    await assert.rejects(
      h.exec(
        `update story_illustration set state = 'pending', failure = null where id = $1`,
        [first.illustrationId],
      ),
    );
    await assert.rejects(
      h.exec(
        'update story_illustration set passage_number = 99 where id = $1',
        [first.illustrationId],
      ),
    );
  });
});
