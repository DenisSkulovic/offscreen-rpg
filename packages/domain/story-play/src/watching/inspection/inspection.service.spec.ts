// Specification: SP-140 (differences), SP-148 and SP-493 (change stream), SP-149 (preview batches).
// Specification: what an inspected attempt spent is what Usage holds as settled for its operation
// (SP-140), and records whose text is gone say so. What the stored texts show is proved in
// inspection.integration.
import { ParticipantService } from '../../story/participant.service.js';
import { openAccounts } from '../../../test/fixtures/open-accounts.js';
import { StorySettingRepository } from '../../story/story-setting.repository.js';
import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import { StoryAccessService } from '../../story/story-access.service.js';
import { InspectionRepository } from './inspection.repository.js';
import { InspectionService } from './inspection.service.js';
import type { PreviewBatch } from './inspection.types.js';
import { PREVIEW_PATTERN, PREVIEW_QUEUE_PIECES } from './preview.rules.js';
import {
  configOver,
  spendingOver,
} from '../../../test/fixtures/illustration-config.js';
import {
  STORY,
  USER,
  serverOf,
  storyUsage,
  ATTEMPT,
  OPERATION,
  ROUTE,
  memberRow,
  rowOf,
  settingRow,
  type Extra,
} from '../../../test/fixtures/illustration-fixtures.js';
import type { SeededOperation } from '@offscreen/usage/testing';
import { storyAttempt, storyStep } from '../../db/tables/progression.table.js';
import { agentToolCall } from '@offscreen/agents/db';
import { storyWorkspaceRevision } from '../../db/tables/record.table.js';
import { storedRows } from '@offscreen/db/testing';
import {
  developer,
  inspectionOver,
  previewOf,
  iterate,
} from '../../../test/fixtures/inspection-over.js';

async function eventsOf(inspection: InspectionService, signal: AbortSignal) {
  const opened = await inspection.events(developer, STORY, signal);
  assert.ok(!('refused' in opened));
  const events = iterate(opened);
  assert.deepEqual((await events.next()).value, {
    type: 'ready',
    storyId: STORY,
    developerId: USER,
  });
  return events;
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

/** The receiving side of the preview channels, subscribed; the result delivers one raw message. */
async function messagesInto(inspection: InspectionService) {
  let deliver: (
    message: string | undefined,
    channel: string | undefined,
  ) => void = () => assert.fail('not subscribed');
  await inspection.receivePreviews({
    subscribePattern: (pattern, listener) => {
      assert.equal(pattern, PREVIEW_PATTERN);
      deliver = listener;
      return Promise.resolve(() => Promise.resolve());
    },
  });
  return (message: string | undefined, channel: string): void => {
    deliver(message, channel);
  };
}

/** The same; the result delivers one batch of an attempt. */
async function channelInto(inspection: InspectionService) {
  const deliver = await messagesInto(inspection);
  return (attemptId: string, batch: PreviewBatch): void => {
    deliver(JSON.stringify(batch), `preview:${attemptId}`);
  };
}

describe('change stream', () => {
  it('SP-148 delivers a hint for the story it follows, coalesced, and ends on abort', async () => {
    const { inspection } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    const first = events.next();
    await turn();
    inspection.announce('other');
    inspection.announce(STORY);
    inspection.announce(STORY);
    assert.deepEqual((await first).value, { type: 'changed' });
    const next = events.next();
    await turn();
    controller.abort();
    assert.equal((await next).done, true);
  });

  it('SP-141 SP-148 a developer not allowed gets no stream, and the refusal is audited', async () => {
    const { inspection, audited } = inspectionOver({ allowlist: [] });
    const { signal } = new AbortController();
    assert.deepEqual(await inspection.events(developer, STORY, signal), {
      refused: 'not_found',
    });
    assert.deepEqual(audited, ['events']);
  });

  it('SP-148 a change committed as soon as `ready` is delivered is not lost', async () => {
    const { inspection } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    inspection.announce(STORY);
    const next = events.next();
    await turn();
    controller.abort();
    assert.deepEqual(await next, { done: false, value: { type: 'changed' } });
  });

  it("SP-148 SP-494 a reconnect tells a developer's stream at a random moment within five seconds", async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const { inspection } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    let told: unknown;
    const next = events.next().then((result) => {
      told = result.value as unknown;
    });

    inspection.announceAll();
    await vi.advanceTimersByTimeAsync(4994);
    const early = told;
    await vi.advanceTimersByTimeAsync(6);

    assert.deepEqual([early, told], [undefined, { type: 'changed' }]);
    await next;
    controller.abort();
  });

  it('SP-493 a developer told of a change is told of the next one a second later', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const { inspection, audited } = inspectionOver();
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    inspection.announce(STORY);
    await events.next();
    let told: unknown;
    inspection.announce(STORY);
    const next = events.next().then((result) => {
      told = result.value as unknown;
    });

    await vi.advanceTimersByTimeAsync(999);
    const early = [told, audited.length];
    await vi.advanceTimersByTimeAsync(1);

    assert.deepEqual(early, [undefined, 2]);
    assert.deepEqual(told, { type: 'changed' });
    await next;
    controller.abort();
  });

  it('SP-148 SP-141 a change is permitted again, and a lost right ends the stream', async () => {
    let allowed = true;
    const { inspection, audited } = inspectionOver({
      mayRead: () => Promise.resolve(allowed),
    });
    const events = await eventsOf(inspection, new AbortController().signal);
    const next = events.next();
    await turn();
    allowed = false;
    inspection.announce(STORY);
    assert.deepEqual(await next, { done: true, value: 'refused' });
    assert.deepEqual(audited, ['events', 'events']);
  });

  it('SP-148 a stream whose right cannot be checked twice ends as unanswered', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    let readable = true;
    const { inspection } = inspectionOver({
      mayRead: () =>
        readable
          ? Promise.resolve(true)
          : Promise.reject(new Error('unreadable')),
    });
    const events = await eventsOf(inspection, new AbortController().signal);
    const next = events.next();
    readable = false;
    inspection.announce(STORY);
    await vi.advanceTimersByTimeAsync(15_000);
    assert.deepEqual(await next, { done: true, value: 'unanswered' });
  });

  it('SP-148 SP-323 a change whose disclosure could not be recorded is given a tick later, once it is', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const audit = { fails: false };
    const { inspection } = inspectionOver({
      saveAudit: () =>
        audit.fails
          ? Promise.reject(new Error('unwritable'))
          : Promise.resolve(),
    });
    const controller = new AbortController();
    const events = await eventsOf(inspection, controller.signal);
    let told: unknown;
    const next = events.next().then((result) => {
      told = result.value as unknown;
    });
    audit.fails = true;
    inspection.announce(STORY);
    await vi.advanceTimersByTimeAsync(10_000);
    audit.fails = false;
    const during = told;

    await vi.advanceTimersByTimeAsync(5_000);

    assert.equal(during, undefined);
    assert.deepEqual(told, { type: 'changed' });
    await next;
    controller.abort();
  });

  it('SP-148 SP-323 a stream whose opening cannot be checked is refused', async () => {
    const { inspection } = inspectionOver({
      mayRead: () => Promise.reject(new Error('unreadable')),
    });
    const { signal } = new AbortController();

    const opened = await inspection.events(developer, STORY, signal);

    assert.deepEqual(opened, { refused: 'not_found' });
  });

  it('SP-148 a tick without a change is a quiet event, checked and audited, and ends a lost right', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let allowed = true;
    const { inspection, audited } = inspectionOver({
      mayRead: () => Promise.resolve(allowed),
    });
    const events = await eventsOf(inspection, new AbortController().signal);
    const quiet = events.next();

    await vi.advanceTimersByTimeAsync(15_000);
    const told = await quiet;
    allowed = false;
    const ended = events.next();
    await vi.advanceTimersByTimeAsync(15_000);

    assert.deepEqual(told, { done: false, value: { type: 'quiet' } });
    assert.deepEqual(await ended, { done: true, value: 'refused' });
    assert.deepEqual(audited, ['events', 'events', 'events']);
  });
});

describe('preview batches', () => {
  it('SP-149 names the first and last piece of each batch', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const controller = new AbortController();
    const batches = await previewOf(hub, 'a', controller.signal);
    await Promise.resolve();
    receive('a', { step: 1, from: 1, to: 1, text: 'x' });
    receive('a', { step: 1, from: 2, to: 2, text: 'y' });
    const first = await batches.next();
    assert.deepEqual(first.value, { step: 1, from: 1, to: 2, text: 'xy' });
    receive('a', { step: 1, from: 3, to: 3, text: 'z' });
    assert.deepEqual((await batches.next()).value, {
      step: 1,
      from: 3,
      to: 3,
      text: 'z',
    });
    controller.abort();
  });

  it('SP-149 SP-181 a message that cannot be read is a lost piece: the ones around it still arrive', async () => {
    const { inspection: hub } = inspectionOver();
    const deliver = await messagesInto(hub);
    const { signal } = new AbortController();
    const batches = await previewOf(hub, 'a', signal);
    const piece = (n: number) =>
      JSON.stringify({ step: 1, from: n, to: n, text: 'x' });
    for (const message of [piece(1), 'not a batch', undefined, piece(3)]) {
      deliver(message, 'preview:a');
    }
    assert.deepEqual((await batches.next()).value, {
      step: 1,
      from: 1,
      to: 1,
      text: 'x',
    });
    assert.deepEqual((await batches.next()).value, {
      step: 1,
      from: 3,
      to: 3,
      text: 'x',
    });
  });

  it('SP-149 a subscriber that lost pieces sees the gap in the numbers', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const controller = new AbortController();
    const batches = await previewOf(hub, 'a', controller.signal);
    for (let i = 0; i < PREVIEW_QUEUE_PIECES + 4; i += 1) {
      receive('a', { step: 1, from: i + 1, to: i + 1, text: 'p' });
    }
    const result = await batches.next();
    assert.ok(result.done !== true);
    const batch = result.value;
    assert.ok(batch.from > 1);
    assert.equal(batch.to, PREVIEW_QUEUE_PIECES + 4);
    controller.abort();
  });
});

describe('who a preview still reaches', () => {
  const piece = { step: 1, from: 1, to: 1, text: 'x' };

  it('SP-141 a refused or failed read check before a batch withholds it and ends the stream', async () => {
    for (const later of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('database gone')),
    ]) {
      let asked = 0;
      const { inspection: hub } = inspectionOver({
        mayRead: () => (asked++ === 0 ? Promise.resolve(true) : later()),
      });
      const receive = await channelInto(hub);
      const { signal } = new AbortController();
      const batches = await previewOf(hub, 'a', signal);
      receive('a', piece);
      assert.deepEqual(await batches.next(), { done: true, value: undefined });
    }
  });

  it('SP-320 SP-141 an erasure withholds the pieces that wait and those written after it, and no preview opens', async () => {
    let erased = false;
    const { inspection: hub } = inspectionOver({
      isErased: () => Promise.resolve(erased),
    });
    const receive = await channelInto(hub);
    const { signal } = new AbortController();
    const waiting = await previewOf(hub, 'a', signal);
    const reading = await previewOf(hub, 'a', signal);
    receive('a', piece);
    assert.deepEqual((await reading.next()).value, piece);
    erased = true;
    receive('a', { step: 1, from: 2, to: 2, text: 'y' });
    for (const batches of [waiting, reading]) {
      assert.deepEqual(await batches.next(), { done: true, value: undefined });
    }
    assert.deepEqual(await hub.preview(developer, 'a', signal), {
      refused: 'not_found',
    });
  });

  it('SP-149 a waiting subscriber gets the next batch of its own attempt, and stops on abort', async () => {
    const { inspection: hub } = inspectionOver();
    const receive = await channelInto(hub);
    const first = new AbortController();
    const second = new AbortController();
    const leaving = await previewOf(hub, 'a', first.signal);
    const staying = await previewOf(hub, 'a', second.signal);
    const [left, next] = [leaving.next(), staying.next()];
    first.abort();
    assert.equal((await left).done, true);
    receive('other', piece);
    receive('a', piece);
    assert.deepEqual((await next).value, piece);
    second.abort();
    assert.equal((await staying.next()).done, true);
  });

  it('SP-148 a stream opened after its caller left ends at once', async () => {
    const { inspection } = inspectionOver();
    const signal = AbortSignal.abort();
    const events = await eventsOf(inspection, signal);
    assert.equal((await events.next()).done, true);
    const batches = await previewOf(inspection, 'a', signal);
    assert.equal((await batches.next()).done, true);
  });
});

describe('published changes', () => {
  const at = { passage: true, libraryId: 'library' };

  it('SP-147 asks the Library for the passage’s edition of the story’s Library, audited', async () => {
    const { inspection, audited, asked } = inspectionOver(at);
    assert.deepEqual(await inspection.listChanges(developer, STORY, 2, 'doc'), {
      items: [],
    });
    assert.deepEqual(asked, [[{ collectionId: 'library', edition: 4 }, 'doc']]);
    assert.deepEqual(audited, ['changes:2']);
  });

  it('SP-141 SP-147 a missing passage or Library, a failed read and a developer not allowed are all not found', async () => {
    for (const given of [
      { libraryId: 'library' },
      { passage: true },
      { ...at, changes: () => Promise.resolve(undefined) },
      { ...at, changes: () => Promise.reject(new Error('gone')) },
      { ...at, allowlist: [] },
    ]) {
      const { inspection } = inspectionOver(given);
      assert.deepEqual(await inspection.listChanges(developer, STORY, 2), {
        refused: 'not_found',
      });
    }
  });

  it('SP-141 an attempt that is gone has no preview', async () => {
    const { inspection } = inspectionOver();
    const { signal } = new AbortController();
    assert.deepEqual(await inspection.preview(developer, 'gone', signal), {
      refused: 'not_found',
    });
  });
});

const STEP = '00000000-0000-4000-8000-0000000000c1';

/** The records of one step with one attempt, a failed one unless a case says otherwise. */
const recordsOf = (
  step: Partial<typeof storyStep.$inferSelect> = {},
  attempt: Partial<typeof storyAttempt.$inferSelect> = { state: 'failed' },
): Extra => [
  { statement: 'insert into "story_inspection_audit"', values: [USER, STORY] },
  {
    statement: 'from "story_step" where "story_step"."story_id" = $1',
    values: [STORY],
    answer: storedRows([
      rowOf(storyStep, {
        id: STEP,
        story_id: STORY,
        capture: {},
        published_passage: step.publishedPassage ?? null,
      }),
    ]),
  },
  {
    statement: 'from "story_attempt" where "story_attempt"."step_id" in ($1)',
    values: [STEP],
    answer: storedRows([
      rowOf(storyAttempt, {
        id: ATTEMPT,
        step_id: STEP,
        operation_id: OPERATION,
        ...attempt,
      }),
    ]),
  },
];

/** What is read once each attempt's expense is known. */
const rest: Extra = [
  { statement: 'from "model_call" inner join', values: [ATTEMPT] },
  { statement: 'from "agent_tool_call"', values: [ATTEMPT] },
  { statement: 'from "story_workspace_revision"', values: [STEP] },
  {
    statement: 'from "story_passage" where "story_passage"."story_id" = $1',
    values: [STORY],
  },
  { statement: 'from "story_setup"', values: [STORY] },
];

const settledAt = (costUsd: string) => ({ state: 'settled', costUsd }) as const;

function inspectionOfStory(
  operation?: Partial<SeededOperation>,
  recorded: Extra = [...recordsOf(), ...rest],
  setting: Record<string, unknown>[] = [{ ...settingRow(), inspect: true }],
) {
  const { db, statements } = serverOf(
    {
      story_setting: setting,
      story_member: [memberRow(true)],
    },
    recorded,
  );
  const { stories, members, captures, receipts } = createStoryServices();
  const inspection = new InspectionService(
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
    new InspectionRepository(db),
    createTextStore(),
    spendingOver({
      ...configOver(db).config,
      usage: storyUsage(operation).services,
    }),
    {
      readChanges: () => assert.fail('no changes are read'),
      listLive: () => assert.fail('no setup was prepared'),
    },
    [USER],
  );
  return { inspection, statements };
}

const stepsWith = (...given: Parameters<typeof inspectionOfStory>) =>
  inspectionOfStory(...given).inspection.listSteps({ userId: USER }, STORY);

it('SP-120 inspecting a started story whose mode is not recorded fails and assumes none', async () => {
  // Disclosure finds the setting once; the read of the mode finds none.
  const disclosed = {
    statement: 'from "story_setting"',
    answer: [{ mode: 'scripted', inspect: true }],
    times: 1,
  };
  await assert.rejects(
    stepsWith({}, [disclosed, ...recordsOf(), ...rest], []),
    /has no setting/,
  );
});

it('SP-140 an attempt’s expense is what its operation has settled, without what it still holds', async () => {
  const steps = await stepsWith({
    allocations: [{ ...ROUTE, capMicrousd: 500_000n }],
    attempts: [
      { ...ROUTE, attemptId: 'a', attemptKey: '1', ...settledAt('0.25') },
      { ...ROUTE, attemptId: 'b', attemptKey: '2', ...settledAt('0.05') },
      { ...ROUTE, attemptId: 'c', attemptKey: '3', amountMicrousd: 9n },
    ],
  });
  assert.ok(!('refused' in steps));
  assert.deepEqual(
    steps[0]?.attempts.map(({ attemptId, expense }) => [attemptId, expense]),
    [[ATTEMPT, '300000']],
  );
});

it('SP-140 an attempt whose operation Usage does not hold is an error, never an expense of nothing', async () => {
  await assert.rejects(stepsWith(), /has no Usage operation/);
});

it('SP-140 SP-145 a published attempt shows its call, tool call and files, and a text that is gone is never shown as an empty text that is there', async () => {
  const text = '00000000-0000-4000-8000-0000000000d1';
  const steps = await stepsWith({}, [
    ...recordsOf(
      { publishedPassage: 1 },
      {
        state: 'published',
        proposal: { publish: [{ path: 'places/quay.md' }] },
      },
    ),
    {
      statement: 'from "model_call" inner join',
      values: [ATTEMPT],
      answer: [
        {
          attemptId: ATTEMPT,
          input_text_id: text,
          result_text_id: null,
          inputs: null,
        },
        {
          attemptId: ATTEMPT,
          input_text_id: text,
          result_text_id: text,
          inputs: null,
        },
      ],
    },
    {
      statement: 'from "agent_tool_call"',
      values: [ATTEMPT],
      answer: storedRows([
        rowOf(agentToolCall, {
          turn_id: ATTEMPT,
          tool: 'write_file',
          state: 'applied',
        }),
      ]),
    },
    {
      statement: 'from "story_workspace_revision"',
      values: [STEP],
      answer: storedRows([
        rowOf(storyWorkspaceRevision, {
          step_id: STEP,
          path: 'draft.md',
          revision: 1,
          text_id: null,
        }),
        rowOf(storyWorkspaceRevision, {
          step_id: STEP,
          path: 'draft.md',
          revision: 2,
          text_id: text,
        }),
      ]),
    },
    {
      statement: 'from "story_passage" where "story_passage"."story_id" = $1',
      values: [STORY],
      answer: [{ number: 1, library_edition: 5 }],
    },
    { statement: 'from "story_setup"', values: [STORY], answer: [] },
    { statement: 'FROM stored_text', values: [STORY], answer: [] },
  ]);
  assert.ok(!('refused' in steps));
  const [step] = steps;
  assert.ok(step);
  assert.equal(step.passage, 1);
  const [attempt] = step.attempts;
  assert.ok(attempt);
  assert.deepEqual(attempt.published, [{ path: 'places/quay.md', version: 5 }]);
  assert.deepEqual(attempt.calls, [
    {
      input: '',
      inputContent: 'corrupt',
      output: null,
      outputContent: null,
      sentWith: null,
    },
    {
      input: '',
      inputContent: 'corrupt',
      output: '',
      outputContent: 'corrupt',
      sentWith: null,
    },
  ]);
  assert.deepEqual(attempt.toolCalls, [
    { name: 'write_file', state: 'applied' },
  ]);
  assert.deepEqual(
    step.workspace.map(({ revision, content }) => [revision, content]),
    [
      [1, 'present'],
      [2, 'corrupt'],
    ],
  );
});

it('SP-323 a read that cannot be audited is denied, and shows nothing', async () => {
  const steps = await stepsWith({}, [
    {
      statement: 'insert into "story_inspection_audit"',
      answer: new Error('the audit is down'),
    },
  ]);
  assert.deepEqual(steps, { refused: 'not_found' });
});

it('SP-145 an attempt that has not run says its calls are not there to be recorded yet', async () => {
  const steps = await stepsWith({}, [
    ...recordsOf({}, { state: 'admitted' }),
    ...rest,
  ]);
  assert.ok(!('refused' in steps));
  assert.deepEqual(steps[0]?.attempts[0]?.coverage, {
    calls: 'not applicable',
    toolCalls: 'not applicable',
  });
});

/** Everything the service offers; the compiler refuses a member that is missing here. */
const OFFERED: Record<keyof InspectionService, 'a read' | 'news it is told'> = {
  events: 'a read',
  listChanges: 'a read',
  listSteps: 'a read',
  preview: 'a read',
  announce: 'news it is told',
  announceAll: 'news it is told',
  receivePreviews: 'news it is told',
};

it('SP-143 inspection offers reads and news only, and reading a step writes nothing but its audit', async () => {
  const names = Object.getOwnPropertyNames(InspectionService.prototype);
  for (const name of Object.keys(OFFERED)) {
    assert.ok(names.includes(name), name);
  }
  const { inspection, statements } = inspectionOfStory({});
  assert.ok(!('refused' in (await inspection.listSteps(developer, STORY))));
  assert.deepEqual(
    statements
      .map(({ text }) => text)
      .filter((text) => /^(insert|update|delete)|for update/iu.test(text))
      .map((text) => text.split(' ').slice(0, 3).join(' ')),
    ['insert into "story_inspection_audit"'],
  );
});
