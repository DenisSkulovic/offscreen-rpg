// Specification: asking for a picture that a passage offers, SP-208, SP-212, SP-420 to SP-424 (VERIFICATION.md,
// Integration).
// The workflow is tested in the durable specification; the image read and erasure (SP-217, SP-218) are here too.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { offerPictures } from '../fixtures/illustration-offers.js';
import {
  ILLUSTRATION_UNIT_PRICE_MICROUSD,
  provision,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';

const QUOTE = String(ILLUSTRATION_UNIT_PRICE_MICROUSD);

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

const ask = (
  actor: Participant,
  storyId: string,
  passage = 1,
  lastAttempt: string | null = null,
) =>
  h.play.requestPicture(actor, {
    storyId,
    passage,
    offer: 1,
    lastAttempt,
  });

async function started(passages = 1) {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, passages);
  return { owner, storyId };
}

/** A started story whose passages each offer two pictures. */
async function story(passages = 1) {
  const made = await started(passages);
  for (let passage = 1; passage <= passages; passage += 1) {
    await offerPictures(h, made.storyId, passage);
  }
  return made;
}

const count = async (sql: string, params: unknown[]) =>
  Number((await h.rows<{ n: string }>(sql, params))[0]?.n);

describe('SP-208, SP-212 pictures', () => {
  it('SP-212 IL-3 IL-31 an admitted request opens one operation that holds the quote alone, and one job, and starts the workflow once', async () => {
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
});

const IMAGE = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
const storage = () => {
  const given = h.internals.config.illustrations?.storage;
  assert.ok(given !== undefined);
  return given;
};
const read = (actor: Participant, storyId: string, passage = 1) =>
  h.play.readIllustration(actor, { storyId, passage, offer: 1 });

const jobOf = async (illustrationId: string) =>
  (
    await h.rows<{ job_id: string }>(
      'select job_id from story_illustration where id = $1',
      [illustrationId],
    )
  )[0]?.job_id ?? '';

/** The first picture of a passage as the job's delivery leaves it: stored, delivered and `shown`. */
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
  it('SP-217 SP-422 a reader gets the image of the passage that shows one, and none of another passage', async () => {
    const { owner, storyId } = await story(2);
    await shown(owner, storyId);
    const reader = await h.addMember(storyId, owner, ['read']);
    for (const actor of [owner, reader]) {
      const image = granted(await read(actor, storyId));
      assert.ok('bytes' in image);
      assert.deepEqual(image.bytes, IMAGE);
      assert.equal(image.contentType, 'image/png');
      assert.equal(
        granted(await h.play.readPassage(actor, storyId, 1)).pictures?.[0]
          ?.state,
        'shown',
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

describe('IL-45 the illustration record', () => {
  it('IL-16 IL-45 the database keeps one live record per offer, of a story that exists and a passage from 1', async () => {
    const { owner, storyId } = await story();
    const first = granted(await ask(owner, storyId));
    await h.exec(
      `update story_illustration set state = 'failed', failure = 'test' where id = $1`,
      [first.illustrationId],
    );
    granted(await ask(owner, storyId, 1, first.illustrationId));
    await assert.rejects(
      h.exec(
        `update story_illustration set state = 'pending', failure = null where id = $1`,
        [first.illustrationId],
      ),
      { constraint: 'story_illustration_live_offer_idx' },
    );
    await assert.rejects(
      h.exec(
        'update story_illustration set story_id = gen_random_uuid() where id = $1',
        [first.illustrationId],
      ),
      { constraint: /^story_illustration_(story_id|offer)_fkey$/ },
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

describe('SP-36 IL-47 a request that is refused leaves nothing behind', () => {
  it('SP-36 IL-47 a payer with no allowance opens no operation, job or record', async () => {
    const { owner, storyId } = await story();
    const poor = await h.participant({ allowance: '0' });
    await h.addMember(storyId, owner, ['read', 'play'], poor);
    const jobs = () => count('select count(*) n from model_image_job', []);
    const before = await jobs();
    assert.deepEqual(await ask(poor, storyId), {
      refused: 'allowance_used_up',
    });
    assert.equal(await jobs(), before);
    for (const table of ['story_illustration', 'usage_operation']) {
      assert.equal(
        await count(`select count(*) n from ${table} where actor_id = $1`, [
          poor.userId,
        ]),
        0,
        table,
      );
    }
  });

  it('IL-31 a payer whose allowance covers the picture alone is granted it', async () => {
    const { owner, storyId } = await story();
    const short = await h.participant({ allowance: QUOTE });
    await h.addMember(storyId, owner, ['read', 'play'], short);
    assert.equal(granted(await ask(short, storyId)).replayed, false);
  });
});

/** A story whose first passage offers two pictures, and what a participant asks and sees of them. */
async function offering() {
  const { owner, storyId } = await story();
  const askFor = (lastAttempt: string | null, actor = owner) =>
    h.play.requestPicture(actor, {
      storyId,
      passage: 1,
      offer: 1,
      lastAttempt,
    });
  const operations = () =>
    count(
      `select count(*) n from usage_operation where subject_id = $1 and purpose = 'story-illustration'`,
      [storyId],
    );
  const pictures = async (actor = owner) =>
    granted(await h.play.readPassage(actor, storyId, 1)).pictures ?? [];
  return { owner, storyId, askFor, operations, pictures };
}

describe('SP-420 to SP-424 a picture that a passage offers', () => {
  it('SP-420 IL-28 two requests at once and a repeated one open one operation and answer the same picture', async () => {
    const { askFor, operations, pictures } = await offering();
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
