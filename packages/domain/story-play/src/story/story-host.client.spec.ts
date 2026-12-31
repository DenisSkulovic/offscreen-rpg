// Specification: what Story Play asks of the application around it, and that a failed start, notice,
// preview or report changes nothing (SP-50, SP-180, SP-181, SP-182, SP-224, SP-227).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import type { AttemptEndReport } from './attempt-end.types.js';
import { StoryHostClient } from './story-host.client.js';
import type { StoryHost } from './story-host.types.js';

const report: AttemptEndReport = {
  storyId: 'story',
  attemptId: 'attempt',
  stepKind: 'opening',
  mode: 'scripted',
  outcome: 'published',
};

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
  }).client.reportAttemptEnd(prepare);
  assert.deepEqual(reports, [report]);
  let prepared = 0;
  await hostOver().client.reportAttemptEnd(() => {
    prepared += 1;
    return prepare();
  });
  assert.equal(prepared, 0);
  await hostOver({ attemptEnded: down }).client.reportAttemptEnd(prepare);
  await hostOver({ attemptEnded: down }).client.reportAttemptEnd(down);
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
    .client.reportAttemptEnd(() => Promise.resolve(report))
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
