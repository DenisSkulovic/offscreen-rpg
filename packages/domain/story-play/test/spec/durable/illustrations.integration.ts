// Specification: the illustration workflow through the real Workflows, SP-214 to SP-216 (Durable).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { provisionDurable } from '../durable-harness.js';
import { illustrationGenerator } from '../harness.js';
import {
  QUOTE,
  granted,
  withCase,
  operationOf,
  stored,
} from '../illustration-cases.js';

describe('SP-214 to SP-216 the illustration workflow', () => {
  it('SP-214 SP-216 a scripted success is stored, shown, settled as charged and closed delivered', async () => {
    await withCase(
      {},
      async ({ h, generator, storyId, illustrationId, storage }) => {
        const noticed = h.notices.length;
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'shown');
        assert.deepEqual(h.notices.slice(noticed), [storyId]);
        assert.equal(done.submission, 'accepted');
        assert.ok(done.objectKey?.startsWith('image-jobs/'));
        assert.equal(done.width, 1024);
        const bytes = await stored(h, storage, illustrationId);
        assert.ok(bytes !== undefined && bytes.byteLength > 0);
        const [row] = await h.rows<{ image_sha256: string; byte_size: string }>(
          'select image_sha256, byte_size::text from model_image_job where subject = $1',
          [illustrationId],
        );
        assert.ok(row !== undefined);
        assert.equal(
          row.image_sha256,
          createHash('sha256').update(bytes).digest('hex'),
        );
        assert.equal(Number(row.byte_size), bytes.byteLength);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(operation.outcome, 'delivered');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.effect_id, done.requestId);
        assert.equal(operation.flags, '0');
        assert.equal(generator.submits, 1);
      },
    );
  });

  it('SP-215 a duplicate workflow start and a rerun submit exactly one job', async () => {
    await withCase({}, async ({ h, generator, illustrationId }) => {
      await Promise.all([
        h.startIllustration(illustrationId),
        h.startIllustration(illustrationId),
      ]);
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      // A closed execution may start again; the record finishes nothing twice.
      await h.startIllustration(illustrationId);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      assert.equal(generator.submits, 1);
      assert.equal((await operationOf(h, illustrationId)).outcome, 'delivered');
    });
  });

  for (const submit of ['lost', 'lost_with_id'] as const) {
    it(`SP-215 a lost submit response (${submit}) is never sent again: the hold stays and the illustration fails`, async () => {
      await withCase({ submit }, async ({ h, generator, illustrationId }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.submission, 'unknown');
        assert.equal(done.failure, 'submission_unknown');
        assert.equal(done.requestId !== null, submit === 'lost_with_id');
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        assert.equal(generator.submits, 1);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.cost, null);
        assert.equal(operation.flags, '1');
        assert.equal(operation.outcome, 'failed');
        assert.equal(
          operation.effect_id,
          submit === 'lost_with_id' ? done.requestId : null,
        );
      });
    });
  }

  it('SP-214 a provider failure with exact zero cost settles as not charged and fails', async () => {
    await withCase(
      { result: 'failure' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'provider_failed');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 an expired result fails with the hold kept and publishes nothing', async () => {
    await withCase(
      { result: 'expired' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'result_expired');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.flags, '1');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 an invalid image fails after settling the charge and publishes nothing', async () => {
    await withCase(
      { image: 'invalid' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'image_invalid');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 a flagged image is charged and never stored or shown: the illustration fails image_flagged', async () => {
    await withCase(
      { result: 'flagged' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'image_flagged');
        assert.equal(done.objectKey, null);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-214 a requester who lost the play capability before authorization is refused: nothing is spent', async () => {
    const generator = illustrationGenerator();
    const h = await provisionDurable({ illustrations: { generator } });
    try {
      const owner = await h.participant();
      const { storyId } = await h.startedStory(owner, 1);
      const member = await h.addMember(storyId, owner, ['read', 'play']);
      const { illustrationId } = granted(
        await h.play.requestIllustration(member, {
          storyId,
          passage: 1,
          maximum: QUOTE,
        }),
      );
      await h.removeMember(storyId, owner, member);
      await h.startIllustration(illustrationId);
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.failure, 'stopped');
      assert.equal(generator.submits, 0);
      const operation = await operationOf(h, illustrationId);
      assert.equal(operation.attempt_state, 'released');
      assert.equal(operation.cost, null);
      assert.equal(operation.outcome, 'failed');
    } finally {
      await h.cleanup();
    }
  });

  it('SP-221 recovery starts a pending illustration whose start was lost, and a running one is left alone', async () => {
    await withCase({}, async ({ h, generator, illustrationId }) => {
      // The request committed and the host's start was lost: nothing runs the record.
      await h.runRecovery();
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      assert.equal(generator.submits, 1);
      // A finished record is no longer pending, so a further pass starts nothing.
      await h.runRecovery();
      assert.equal(generator.submits, 1);
    });
  });

  it('SP-213 reading and choosing work while an illustration is pending', async () => {
    await withCase(
      { delayMs: 4000 },
      async ({ h, owner, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        const view = granted(await h.play.readStory(owner, storyId));
        assert.equal(view.passage?.number, 1);
        const maximum = await h.maximumFor(owner, storyId);
        granted(
          await h.play.choose(owner, {
            storyId,
            passage: 1,
            option: 0,
            maximum,
          }),
        );
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
      },
    );
  });
});
