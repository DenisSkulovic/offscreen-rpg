// Specification: the illustration workflow through the real Workflows, SP-214, IL-9, IL-10 (Durable).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  withCase,
  operationOf,
  stored,
} from '../../fixtures/illustration-cases.js';

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal();
});
afterAll(async () => {
  await temporal.close();
});

describe('SP-214, IL-9, IL-10 the illustration workflow', () => {
  it('SP-214 IL-10 IL-4 IL-21 a scripted success is stored, shown, settled as charged and closed delivered', async () => {
    await withCase(
      temporal,
      {},
      async ({ h, generator, storyId, illustrationId, storage }) => {
        const noticed = h.notices.length;
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'shown');
        // The notice follows the stored picture in a step of its own.
        await h.awaitIllustrationClosed(illustrationId);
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
        assert.equal(operation.basis, 'reported');
        assert.equal(generator.submits, 1);
        assert.equal(h.describer.requests.length, 1);
        // The description cost its own amount, and the close released the rest of it.
        const allocations = await h.rows(
          `select al.source, al.settled_microusd::text as settled, al.reserved_microusd::text as reserved
             from story_illustration i
             join model_image_job j on j.id = i.job_id
             join usage_allocation al on al.operation_id = j.operation_id
            where i.id = $1 order by al.source`,
          [illustrationId],
        );
        assert.deepEqual(allocations, [
          { source: 'image', settled: '40000', reserved: '0' },
          { source: 'llm', settled: '123', reserved: '0' },
        ]);
      },
    );
  });

  it('IL-9 a duplicate workflow start and a rerun submit exactly one job', async () => {
    await withCase(temporal, {}, async ({ h, generator, illustrationId }) => {
      await Promise.all([
        h.startIllustration(illustrationId),
        h.startIllustration(illustrationId),
      ]);
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      // A closed execution may start again; the record finishes nothing twice.
      await h.awaitIllustrationClosed(illustrationId);
      await h.startIllustration(illustrationId);
      await h.awaitIllustrationClosed(illustrationId);
      assert.equal(generator.submits, 1);
      assert.equal((await operationOf(h, illustrationId)).outcome, 'delivered');
    });
  });

  it('SP-221 recovery starts a pending illustration whose start was lost, and a running one is left alone', async () => {
    await withCase(temporal, {}, async ({ h, generator, illustrationId }) => {
      // The request committed and the host's start was lost: nothing runs the record.
      await h.runRecovery();
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      assert.equal(generator.submits, 1);
      // A finished record is no longer pending, so a further pass starts nothing.
      await h.runRecovery();
      assert.equal(generator.submits, 1);
    });
  });
});
