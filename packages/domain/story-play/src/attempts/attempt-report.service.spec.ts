// Specification: the report of how an attempt ended, read after its end and given to the host
// (SP-224, SP-182), with the trace of it (SP-484). What the report holds is its rules' specification; that each end gives one is
// AttemptService's.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { storedRows } from '@offscreen/db/testing';
import { measurements } from '@offscreen/observability/testing';
import { storyAttempt, storyStep } from '../db/tables/progression.table.js';
import type {
  AttemptEndReport,
  AttemptRecord,
} from '../story/attempt-end.types.js';
import type { StoryHost } from '../story/story-host.types.js';
import { StoryHostClient } from '../story/story-host.client.js';
import { AttemptReportService } from './attempt-report.service.js';
import type { AttemptTraceService } from './attempt-trace.service.js';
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

const RECORD: AttemptRecord = {
  name: 'storyteller attempt',
  startedAtMs: 0,
  endedAtMs: 1,
  failed: false,
  attributes: {},
};

/** The service over one ended attempt of a step of this kind, and its operation. */
function serviceOver(
  kind: 'opening' | 'continuation',
  unreadable = false,
  startedAt: string | null = null,
  takes: (keyof StoryHost)[] = ['attemptEnded'],
) {
  // A joined row answers by column name: the two tables share `id`, which is the attempt's.
  const row = {
    ...rowOf(storyStep, { kind }),
    ...rowOf(storyAttempt, {
      id: ATTEMPT,
      story_id: STORY,
      operation_id: OPERATION,
      started_at: startedAt,
    }),
  };
  const { db, statements } = serverOf({}, [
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
  const records: AttemptRecord[] = [];
  const traced: Parameters<AttemptTraceService['trace']>[] = [];
  const host = new StoryHostClient(
    {
      startAttempt: () => Promise.resolve(),
      notify: () => undefined,
      ...(takes.includes('attemptEnded') && {
        attemptEnded: (report) => void reports.push(report),
      }),
      ...(takes.includes('recordAttempt') && {
        recordAttempt: (made) => void records.push(made),
      }),
    },
    [],
  );
  const service = new AttemptReportService(
    new AttemptRepository(db, () => NOW),
    spendingOver(config),
    {
      trace: (...of) => {
        traced.push(of);
        return Promise.resolve(RECORD);
      },
    },
    host,
    () => NOW,
  );
  return { service, reports, records, traced, statements, usage };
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

it('SP-473 SP-474 an ended attempt is measured once: its seconds since its start, by kind, mode, outcome and reason, and by no id', async () => {
  const collect = measurements();
  const started = new Date(NOW.getTime() - 12_000).toISOString();
  const { service, reports } = serviceOver('continuation', false, started);

  await service.report(ATTEMPT, { outcome: 'failed', reason: 'deadline' });

  const [measured, ...rest] = await collect();
  assert.deepEqual(rest, []);
  assert.equal(measured?.name, 'offscreen.story.attempt.duration');
  assert.equal(measured.unit, 's');
  assert.equal(measured.count, 1);
  assert.equal(measured.sum, 12);
  assert.deepEqual(measured.attributes, {
    'offscreen.story.step.kind': 'continuation',
    'offscreen.story.mode': reports[0]?.mode,
    'offscreen.story.attempt.outcome': 'failed',
    'offscreen.story.attempt.reason': 'deadline',
  });
});

it('SP-473 SP-474 a published attempt has no reason, and one that never started counts with zero seconds', async () => {
  const collect = measurements();
  const { service } = serviceOver('opening');

  await service.report(ATTEMPT, { outcome: 'published' });

  const [measured] = await collect();
  assert.equal(measured?.sum, 0);
  assert.equal('offscreen.story.attempt.reason' in measured.attributes, false);
  assert.equal(
    measured.attributes['offscreen.story.attempt.outcome'],
    'published',
  );
});

it('SP-473 an attempt of which no report can be made is not measured', async () => {
  const collect = measurements();
  const { service } = serviceOver('opening', true);

  await service.report(ATTEMPT, { outcome: 'failed', reason: 'deadline' });

  assert.deepEqual(await collect(), []);
});

it('SP-484 the report and the trace are made of one read of the attempt', async () => {
  const both = serviceOver('opening', false, null, [
    'attemptEnded',
    'recordAttempt',
  ]);
  const ending = { outcome: 'failed', reason: 'deadline' } as const;
  await both.service.report(ATTEMPT, ending);
  assert.equal(both.reports.length, 1);
  assert.deepEqual(both.records, [RECORD]);
  assert.equal(both.statements.length, 1);
  assert.equal(both.usage.inputsOf('findOperation').length, 1);
  const [[ended, asked] = [], ...rest] = both.traced;
  assert.deepEqual(rest, []);
  assert.equal(ended?.attempt.id, ATTEMPT);
  assert.equal(ended.operation.mode, both.reports[0]?.mode);
  assert.deepEqual(asked, ending);
});

it('SP-484 a host that takes only the trace is given it without a report', async () => {
  const { service, records, reports } = serviceOver('opening', false, null, [
    'recordAttempt',
  ]);
  await service.report(ATTEMPT, { outcome: 'published' });
  assert.deepEqual(records, [RECORD]);
  assert.deepEqual(reports, []);
});
