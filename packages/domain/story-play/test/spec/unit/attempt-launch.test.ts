// Specification: what follows the commit of a command that admitted an attempt (SP-50, SP-180).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ChangeNoticeService } from '../../../src/progress/change-notice.service.js';
import { AttemptLaunchService } from '../../../src/admitting-an-attempt/attempt-launch.service.js';

it('SP-50 SP-180 a start or a notice that failed after the commit does not fail the command', async (t) => {
  const reported = t.mock.method(console, 'error', () => undefined);
  const down = () => Promise.reject(new Error('down'));
  await new AttemptLaunchService(down, new ChangeNoticeService(down)).launch(
    'story',
    'attempt',
  );
  assert.deepEqual(
    reported.mock.calls.map(({ arguments: [line] }) => String(line)),
    [
      'story play: attempt attempt was not started',
      'story play: story story was not announced',
    ],
  );
});

it('SP-50 SP-180 a launch starts the attempt and then tells the readers, and a story announced alone starts nothing', async () => {
  const done: string[] = [];
  const notices = new ChangeNoticeService(
    (storyId) => void done.push(`notify ${storyId}`),
  );
  const launcher = new AttemptLaunchService((attemptId) => {
    done.push(`start ${attemptId}`);
    return Promise.resolve();
  }, notices);
  await launcher.launch('story', 'attempt');
  assert.deepEqual(done.splice(0), ['start attempt', 'notify story']);
  await notices.announce('story');
  assert.deepEqual(done, ['notify story']);
});

it('SP-180 a publication’s notice reaches the readers too, and one that fails is not even logged', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  const told: string[] = [];
  await new ChangeNoticeService(
    (storyId) => void told.push(storyId),
  ).announceSilently('story');
  assert.deepEqual(told, ['story']);
  await new ChangeNoticeService(() =>
    Promise.reject(new Error('down')),
  ).announceSilently('story');
  assert.equal(logged.mock.callCount(), 0);
});
