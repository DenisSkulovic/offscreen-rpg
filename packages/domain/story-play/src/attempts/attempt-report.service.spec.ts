// Specification: the report of how an attempt ended, read after its end and given to the host
// (SP-224, SP-182). What the report holds is its rules' specification; that each end gives one is
// AttemptService's.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { storedRows } from '@offscreen/db/testing';
import { storyAttempt, storyStep } from '../db/tables/progression.table.js';
import type { AttemptEndReport } from '../story/attempt-end.types.js';
import { StoryHostClient } from '../story/story-host.client.js';
import { AttemptReportService } from './attempt-report.service.js';
import { AttemptRepository } from './attempt.repository.js';
import {
  configOver,
  spendingOver,
} from '../../test/fixtures/illustration-config.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  rowOf,
  serverOf,
  storyUsage,
} from '../../test/fixtures/illustration-fixtures.js';

/** The service over one ended attempt of a step of this kind, and its operation. */
function serviceOver(kind: 'opening' | 'continuation', unreadable = false) {
  // A joined row answers by column name: the two tables share `id`, which is the attempt's.
  const row = {
    ...rowOf(storyStep, { kind }),
    ...rowOf(storyAttempt, {
      id: ATTEMPT,
      story_id: STORY,
      operation_id: OPERATION,
    }),
  };
  const { db } = serverOf({}, [
    {
      statement: 'from "story_attempt" inner join "story_step"',
      values: [ATTEMPT],
      answer: storedRows([row]),
    },
  ]);
  const usage = storyUsage({});
  if (unreadable) {
    usage.answer('findOperation', new Error('unreadable'));
  }
  const { config } = configOver(db, { usage });
  const reports: AttemptEndReport[] = [];
  const host = new StoryHostClient(
    {
      startAttempt: () => Promise.resolve(),
      notify: () => undefined,
      attemptEnded: (report) => void reports.push(report),
    },
    [],
  );
  const service = new AttemptReportService(
    new AttemptRepository(db, () => NOW),
    spendingOver(config),
    host,
  );
  return { service, reports };
}

it('SP-224 a published continuation reports its kind and no reason', async () => {
  const { service, reports } = serviceOver('continuation');
  await service.report(ATTEMPT, { outcome: 'published' });
  assert.equal(reports[0]?.stepKind, 'continuation');
  assert.ok(reports.every((report) => !('reason' in report)));
});

it('SP-182 an attempt whose operation cannot be read gets no report and no error', async () => {
  const { service, reports } = serviceOver('opening', true);
  await service.report(ATTEMPT, { outcome: 'failed', reason: 'deadline' });
  assert.deepEqual(reports, []);
});
