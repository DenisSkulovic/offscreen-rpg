// Specification: asking for an illustration of a passage, SP-208, SP-212, SP-213 (VERIFICATION.md, Integration).
// The workflow is tested in the durable specification; the image read and erasure (SP-217, SP-218) are here too.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  ILLUSTRATION_DESCRIPTION_CAP_MICROUSD,
  ILLUSTRATION_UNIT_PRICE_MICROUSD,
  provision,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';

const QUOTE = String(ILLUSTRATION_UNIT_PRICE_MICROUSD);
const DESCRIPTION = String(ILLUSTRATION_DESCRIPTION_CAP_MICROUSD);

let h: Harness;
beforeAll(async () => {
  h = await provision({ illustrations: true });
});
afterAll(async () => {
  await h.cleanup();
});

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

const ask = (actor: Participant, storyId: string, passage = 1) =>
  h.play.requestIllustration(actor, { storyId, passage });

async function story(passages = 1) {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, passages);
  return { owner, storyId };
}

const count = async (sql: string, params: unknown[]) =>
  Number((await h.rows<{ n: string }>(sql, params))[0]?.n);

describe('SP-208, SP-212, SP-213 illustrations', () => {
  it('SP-212 IL-4 an admitted request opens one operation that holds the quote and the description cap, and one job, and starts the workflow once', async () => {
    const { owner, storyId } = await story();
    const asked = granted(await ask(owner, storyId));
    assert.equal(asked.replayed, false);
    assert.deepEqual(h.illustrationsStarted.slice(-1), [asked.illustrationId]);
    const rows = await h.rows(
      `select al.source, al.provider, al.item, al.cap_microusd::text, o.max_attempts, o.purpose,
              i.state, j.submission, i.actor_id
         from story_illustration i
         join model_image_job j on j.id = i.job_id
         join usage_operation o on o.id = j.operation_id
         join usage_allocation al on al.operation_id = o.id
        where i.id = $1 order by al.source`,
      [asked.illustrationId],
    );
    const common = {
      max_attempts: 4,
      purpose: 'story-illustration',
      state: 'pending',
      submission: 'unsent',
      actor_id: owner.userId,
    };
    assert.deepEqual(rows, [
      {
        source: 'image',
        provider: 'scripted',
        item: 'e2e/image',
        cap_microusd: QUOTE,
        ...common,
      },
      {
        source: 'llm',
        provider: 'scripted',
        item: 'e2e/scripted',
        cap_microusd: DESCRIPTION,
        ...common,
      },
    ]);
  });

  it('IL-1 a second request returns the live illustration and opens nothing', async () => {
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
});

const IMAGE = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
const storage = () => {
  const given = h.internals.config.illustrations?.storage;
  assert.ok(given !== undefined);
  return given;
};
const read = (actor: Participant, storyId: string, passage = 1) =>
  h.play.readIllustration(actor, { storyId, passage });

const jobOf = async (illustrationId: string) =>
  (
    await h.rows<{ job_id: string }>(
      'select job_id from story_illustration where id = $1',
      [illustrationId],
    )
  )[0]?.job_id ?? '';

/** The passage's illustration as the job's delivery leaves it: stored, delivered and `shown`. */
async function shown(owner: Participant, storyId: string, passage = 1) {
  const { illustrationId } = granted(await ask(owner, storyId, passage));
  const jobId = await jobOf(illustrationId);
  const key = `image-jobs/${jobId}`;
  await storage().putIfAbsent(key, IMAGE, 'image/png');
  await h.exec(
    `update model_image_job
        set state = 'delivered', request_id = 'req-shown', content_type = 'image/png', width = 1024, height = 768,
            byte_size = $2, image_sha256 = $3
      where id = $1`,
    [jobId, IMAGE.byteLength, createHash('sha256').update(IMAGE).digest('hex')],
  );
  await h.exec(`update story_illustration set state = 'shown' where id = $1`, [
    illustrationId,
  ]);
  return { illustrationId, jobId, key };
}

describe('SP-217 reading the stored image', () => {
  it('SP-217 SP-213 a reader gets the image of the passage that shows one, and none of another passage', async () => {
    const { owner, storyId } = await story(2);
    await shown(owner, storyId);
    const reader = await h.addMember(storyId, owner, ['read']);
    for (const actor of [owner, reader]) {
      const image = granted(await read(actor, storyId));
      assert.ok('bytes' in image);
      assert.deepEqual(image.bytes, IMAGE);
      assert.equal(image.contentType, 'image/png');
      assert.deepEqual(
        granted(await h.play.readPassage(actor, storyId, 1)).illustration,
        { state: 'shown', width: 1024, height: 768 },
      );
      assert.deepEqual(await read(actor, storyId, 2), { refused: 'not_found' });
    }
  });
});

describe('SP-218 erasure of illustrations', () => {
  it('SP-218 IMJ-57 erasing the story deletes every record, answers the read not_found and queues the reached jobs for disposal, holding nothing of the story', async () => {
    const { owner, storyId } = await story(2);
    const { illustrationId: failed } = granted(await ask(owner, storyId, 2));
    const unsent = await jobOf(failed);
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'x' where id = $1`,
      [failed],
    );
    const { jobId: reached, key } = await shown(owner, storyId, 1);
    await h.play.eraseStory(storyId);
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1`,
        [storyId],
      ),
      0,
    );
    assert.deepEqual(await read(owner, storyId), { refused: 'not_found' });
    // The bytes stay until the recovery pass works the queue, which names the image by the job id.
    assert.deepEqual(await storage().get(key, 1 << 20), IMAGE);
    const queued = await h.rows<{
      id: string;
      request_id: string;
      route: string;
    }>(
      `select d.id, j.request_id, j.route from model_image_job_disposal d
         join model_image_job j using (id) where d.id in ($1, $2)`,
      [reached, unsent],
    );
    assert.deepEqual(queued, [
      { id: reached, request_id: 'req-shown', route: 'scripted' },
    ]);
  });

  it('SP-218 a pending record is deleted with the story and its job stays to meet the erasure as gone (IMJ-46)', async () => {
    const { owner, storyId } = await story();
    const jobId = await jobOf(
      granted(await ask(owner, storyId)).illustrationId,
    );
    await h.play.eraseStory(storyId);
    assert.equal(
      await count(
        `select count(*) n from story_illustration where story_id = $1`,
        [storyId],
      ),
      0,
    );
    assert.equal(
      await count(
        `select count(*) n from model_image_job where id = $1 and state = 'pending'`,
        [jobId],
      ),
      1,
    );
  });
});

describe('IL-15 the illustration record', () => {
  it('IL-15 IL-16 the database keeps one live record per passage, of a story that exists and a passage from 1', async () => {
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
      { constraint: 'story_illustration_live_passage_idx' },
    );
    await assert.rejects(
      h.exec(
        'update story_illustration set story_id = gen_random_uuid() where id = $1',
        [first.illustrationId],
      ),
      { constraint: 'story_illustration_story_id_fkey' },
    );
    await assert.rejects(
      h.exec('update story_illustration set passage_number = 0 where id = $1', [
        first.illustrationId,
      ]),
      { constraint: 'story_illustration_passage_number_check' },
    );
  });

  it('SP-208 a request for a passage that is not published is refused, and nothing is recorded', async () => {
    const { owner, storyId } = await story();
    assert.deepEqual(await ask(owner, storyId, 99), { refused: 'not_found' });
    assert.equal(
      await count(
        'select count(*) n from story_illustration where story_id = $1',
        [storyId],
      ),
      0,
    );
  });
});

describe('SP-36 IL-1 a request that is refused leaves nothing behind', () => {
  it('SP-36 IL-1 a payer with no allowance opens no operation, job or record', async () => {
    const { owner, storyId } = await story();
    const poor = await h.participant({ allowance: '1' });
    await h.addMember(storyId, owner, ['read', 'play'], poor);
    const jobs = () => count('select count(*) n from model_image_job', []);
    const before = await jobs();
    assert.deepEqual(await ask(poor, storyId), {
      refused: 'allowance_used_up',
    });
    assert.equal(await jobs(), before);
    assert.equal(
      await count(
        'select count(*) n from story_illustration where story_id = $1',
        [storyId],
      ),
      0,
    );
    assert.equal(
      await count(
        `select count(*) n from usage_operation where story_id = $1 and purpose = 'story-illustration'`,
        [storyId],
      ),
      0,
    );
  });

  it('IL-4 IL-47 a payer whose allowance covers the picture and not the description is refused, and nothing is held', async () => {
    const { owner, storyId } = await story();
    const short = await h.participant({ allowance: QUOTE });
    await h.addMember(storyId, owner, ['read', 'play'], short);
    assert.deepEqual(await ask(short, storyId), {
      refused: 'allowance_used_up',
    });
    for (const table of ['story_illustration', 'usage_operation']) {
      assert.equal(
        await count(`select count(*) n from ${table} where actor_id = $1`, [
          short.userId,
        ]),
        0,
        table,
      );
    }
  });
});

/** A story whose first passage offers two pictures, saved as its publication saves them. */
async function offering() {
  const { owner, storyId } = await story();
  await h.exec(
    `insert into story_illustration_offer (story_id, passage_number, number, place, shape, title, description, prompt)
     values ($1, 1, 1, 0, 'square', 'Gates', 'Stone gates.', 'Draw the gates.'),
            ($1, 1, 2, 1, 'landscape', 'Road', 'A road.', 'Draw the road.')`,
    [storyId],
  );
  const askFor = (lastAttempt: string | null, actor = owner) =>
    h.play.requestPicture(actor, {
      storyId,
      passage: 1,
      offer: 1,
      lastAttempt,
    });
  const operations = () =>
    count(
      `select count(*) n from usage_operation where story_id = $1 and purpose = 'story-illustration'`,
      [storyId],
    );
  const pictures = async (actor = owner) =>
    granted(await h.play.readPassage(actor, storyId, 1)).pictures ?? [];
  return { owner, storyId, askFor, operations, pictures };
}

describe('SP-420 to SP-424 a picture that a passage offers', () => {
  it('SP-420 IL-28 two requests at once and a repeated one open one operation and answer the same picture', async () => {
    const { storyId, askFor, operations, pictures } = await offering();
    const [first, second] = (
      await Promise.all([askFor(null), askFor(null)])
    ).map(granted);
    assert.equal(first?.illustrationId, second?.illustrationId);
    assert.deepEqual([first?.replayed, second?.replayed].sort(), [false, true]);
    assert.equal(granted(await askFor(null)).replayed, true);
    assert.equal(await operations(), 1);
    assert.deepEqual(
      (await pictures()).map(({ number, state }) => [number, state]),
      [
        [1, 'pending'],
        [2, 'offered'],
      ],
    );
    assert.deepEqual(
      await h.play.requestIllustration((await story()).owner, {
        storyId,
        passage: 1,
      }),
      { refused: 'not_found' },
    );
  });

  it('SP-421 after a failure an old request is out_of_date and opens nothing, and one that names the attempt opens the next', async () => {
    const { askFor, operations } = await offering();
    const { illustrationId } = granted(await askFor(null));
    await h.exec(
      `update story_illustration set state = 'failed' where id = $1`,
      [illustrationId],
    );
    assert.deepEqual(await askFor(null), { refused: 'out_of_date' });
    assert.equal(await operations(), 1);
    const next = granted(await askFor(illustrationId));
    assert.notEqual(next.illustrationId, illustrationId);
    assert.equal(await operations(), 2);
  });

  it('SP-422 SP-423 SP-424 a shown picture is read by its number and counted, and a reader is given only that one', async () => {
    const { owner, storyId, askFor, pictures } = await offering();
    const { illustrationId } = granted(await askFor(null));
    const jobId = await jobOf(illustrationId);
    await storage().putIfAbsent(`image-jobs/${jobId}`, IMAGE, 'image/png');
    await h.exec(
      `update model_image_job
          set state = 'delivered', request_id = 'req-offer', content_type = 'image/png', width = 992, height = 992,
              byte_size = $2, image_sha256 = $3
        where id = $1`,
      [
        jobId,
        IMAGE.byteLength,
        createHash('sha256').update(IMAGE).digest('hex'),
      ],
    );
    await h.exec(
      `update story_illustration set state = 'shown' where id = $1`,
      [illustrationId],
    );
    const reader = await h.addMember(storyId, owner, ['read']);
    const image = granted(
      await h.play.readIllustration(reader, { storyId, passage: 1, offer: 1 }),
    );
    assert.ok('bytes' in image);
    assert.deepEqual(
      await h.play.readIllustration(reader, { storyId, passage: 1, offer: 2 }),
      { refused: 'not_found' },
    );
    assert.deepEqual(await pictures(reader), [
      {
        number: 1,
        place: 0,
        shape: 'square',
        title: 'Gates',
        description: 'Stone gates.',
        state: 'shown',
      },
    ]);
    const page = granted(await h.play.listPassages(reader, storyId));
    assert.equal(page.items[0]?.pictures, 1);
    assert.deepEqual(await askFor(null, reader), { refused: 'not_found' });
  });
});
