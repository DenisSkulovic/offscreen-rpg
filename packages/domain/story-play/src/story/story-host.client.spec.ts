// Specification: what Story Play asks of the application around it, and that a failed start, notice,
// preview or report changes nothing (SP-50, SP-180, SP-181, SP-182, SP-224, SP-227, SP-484).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import type { AttemptEndReport, AttemptRecord } from './attempt-end.types.js';
import { StoryHostClient } from './story-host.client.js';
import type { StoryHost } from './story-host.types.js';

const report: AttemptEndReport = {
  storyId: 'story',
  attemptId: 'attempt',
  stepKind: 'opening',
  mode: 'scripted',
  outcome: 'published',
};

const record: AttemptRecord = {
  name: 'storyteller attempt',
  startedAtMs: 0,
  endedAtMs: 1,
  failed: false,
  attributes: {},
};

/** What is told of an end, with this report. */
const told = (made: () => Promise<AttemptEndReport | undefined>) => ({
  report: made,
  record: () => Promise.resolve(record),
});

const down = () => Promise.reject(new Error('down'));

function hostOver(given: Partial<StoryHost> = {}) {
  const done: string[] = [];
  const host: StoryHost = {
    startAttempt: (id, actorId) =>
      Promise.resolve(void done.push(`start ${id} ${actorId}`)),
    notify: (id) => void done.push(`notify ${id}`),
    ...given,
  };
  const listener = {
    announce: (id: string) => void done.push(`listener ${id}`),
    announceAll: () => undefined,
  };
  return { client: new StoryHostClient(host, [listener]), done };
}

const lines = (calls: readonly unknown[][]) =>
  calls.map(([line]) => String(line));

it('SP-50 SP-180 a start or a notice that failed after the commit does not fail the command', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { client } = hostOver({ startAttempt: down, notify: down });
  await client.launchAttempt('story', 'attempt', 'actor');
  assert.deepEqual(lines(logged.mock.calls), [
    'story play: attempt attempt was not started',
    'story play: story story was not announced',
  ]);
});

it('SP-50 SP-180 a launch starts the attempt, then tells this process before the host', async () => {
  const { client, done } = hostOver();
  await client.launchAttempt('story', 'attempt', 'actor');
  assert.deepEqual(done.splice(0), [
    'start attempt actor',
    'listener story',
    'notify story',
  ]);
  await client.announce('story');
  assert.deepEqual(done, ['listener story', 'notify story']);
});

it('SP-180 a publication’s notice reaches the readers too, and one that fails is not even logged', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const told = hostOver();
  await told.client.announceSilently('story');
  assert.deepEqual(told.done, ['listener story', 'notify story']);
  await hostOver({ notify: down }).client.announceSilently('story');
  assert.equal(logged.mock.calls.length, 0);
});

it('SP-212 an illustration start that fails is logged, recovery sees it, and a host without illustrations starts none', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const job = { illustrationId: 'i', jobId: 'j', actorId: 'actor' };
  const { client } = hostOver({ startIllustration: down });
  await client.launchIllustration(job);
  assert.deepEqual(lines(logged.mock.calls), [
    'story play: illustration i was not started',
  ]);
  await assert.rejects(client.startIllustration(job), /down/);
  await hostOver().client.launchIllustration(job);
  assert.equal(logged.mock.calls.length, 1);
});

it('SP-111 recovery gets a failed start and a failed lookup as errors', async () => {
  const asked = { attemptId: 'attempt', executionRef: null };
  const failing = hostOver({ startAttempt: down, lookupExecution: down });
  await assert.rejects(failing.client.startAttempt('attempt', 'actor'), /down/);
  await assert.rejects(failing.client.lookupExecution(asked), /down/);
  await assert.rejects(
    hostOver().client.lookupExecution(asked),
    /cannot look an execution up/,
  );
  const { client } = hostOver({
    lookupExecution: () => Promise.resolve('unknown'),
  });
  assert.equal(await client.lookupExecution(asked), 'unknown');
});

it('SP-181 a preview reaches the host, and the answer says whether the host took it', async () => {
  const offered: string[] = [];
  const answer = (client: StoryHostClient): Promise<unknown> =>
    client.openPreview('attempt', 2)('words');
  const taking = hostOver({
    preview: (id: string, step: number) => (text: string) =>
      void offered.push(`${id} ${String(step)}: ${text}`),
  }).client;
  assert.equal(await answer(taking), true);
  assert.deepEqual(offered, ['attempt 2: words']);
  assert.equal(await answer(hostOver({ preview: () => down }).client), false);
  assert.equal(await answer(hostOver().client), false);
});

it('SP-224 SP-182 the host gets the report; nothing is read without a sink, and a failure is swallowed', async () => {
  const reports: AttemptEndReport[] = [];
  const prepare = () => Promise.resolve(report);
  await hostOver({
    attemptEnded: (made) => void reports.push(made),
  }).client.reportAttemptEnd(told(prepare));
  assert.deepEqual(reports, [report]);
  let prepared = 0;
  await hostOver().client.reportAttemptEnd(
    told(() => {
      prepared += 1;
      return prepare();
    }),
  );
  assert.equal(prepared, 0);
  await hostOver({ attemptEnded: down }).client.reportAttemptEnd(told(prepare));
  await hostOver({ attemptEnded: down }).client.reportAttemptEnd(told(down));
});

it('SP-327 a report that never finishes is left behind after 5 seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  let done = false;
  const reported = hostOver({
    attemptEnded: () => new Promise(() => undefined),
  })
    .client.reportAttemptEnd(told(() => Promise.resolve(report)))
    .then(() => {
      done = true;
    });
  await new Promise(setImmediate);
  vi.advanceTimersByTime(4_999);
  await new Promise(setImmediate);
  assert.equal(done, false);
  vi.advanceTimersByTime(1);
  await reported;
});

it('SP-484 the host gets the record and the report, each made only for a host that takes it', async () => {
  const given: unknown[] = [];
  const made: string[] = [];
  const makers = {
    report: () => Promise.resolve((made.push('report'), report)),
    record: () => Promise.resolve((made.push('record'), record)),
  };
  const recordAttempt = (taken: AttemptRecord) => void given.push(taken);
  const attemptEnded = (taken: AttemptEndReport) => void given.push(taken);
  await hostOver({ recordAttempt }).client.reportAttemptEnd(makers);
  assert.deepEqual(given.splice(0), [record]);
  assert.deepEqual(made.splice(0), ['record']);
  await hostOver({ recordAttempt, attemptEnded }).client.reportAttemptEnd(
    makers,
  );
  assert.deepEqual(given.splice(0), [report, record]);
  await hostOver().client.reportAttemptEnd(makers);
  assert.deepEqual(made.splice(0), ['report', 'record']);
});

it('SP-484 a record that fails or is not made keeps neither the end nor the report, nor the other way round', async () => {
  const given: unknown[] = [];
  const recordAttempt = (taken: AttemptRecord) => void given.push(taken);
  const attemptEnded = (taken: AttemptEndReport) => void given.push(taken);
  const reported = () => Promise.resolve(report);
  const recorded = () => Promise.resolve(record);
  const throwing = () => {
    throw new Error('no tracer');
  };
  await hostOver({
    recordAttempt: throwing,
    attemptEnded,
  }).client.reportAttemptEnd({ report: reported, record: recorded });
  assert.deepEqual(given.splice(0), [report]);
  const both = hostOver({ recordAttempt, attemptEnded }).client;
  await both.reportAttemptEnd({ report: reported, record: down });
  assert.deepEqual(given.splice(0), [report]);
  await both.reportAttemptEnd({ report: down, record: recorded });
  assert.deepEqual(given.splice(0), [record]);
  await both.reportAttemptEnd({
    report: () => Promise.resolve(undefined),
    record: () => Promise.resolve(undefined),
  });
  assert.deepEqual(given, []);
});

it('SP-484 SP-327 a record and a report that never finish are left behind together after 5 seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const never = () => new Promise<never>(() => undefined);
  let done = false;
  const reported = hostOver({
    attemptEnded: never,
    recordAttempt: () => undefined,
  })
    .client.reportAttemptEnd({
      report: () => Promise.resolve(report),
      record: never,
    })
    .then(() => {
      done = true;
    });
  await new Promise(setImmediate);
  vi.advanceTimersByTime(4_999);
  await new Promise(setImmediate);
  assert.equal(done, false);
  vi.advanceTimersByTime(1);
  await reported;
});
