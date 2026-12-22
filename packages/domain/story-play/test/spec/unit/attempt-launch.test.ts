// Specification: what follows the commit of a command that admitted an attempt (SP-50, SP-180).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AttemptLaunchService } from '../../../src/admitting-an-attempt/attempt-launch.service.js';

it('SP-50 SP-180 a start or a notice that failed after the commit does not fail the command', async (t) => {
  const reported = t.mock.method(console, 'error', () => undefined);
  const down = () => Promise.reject(new Error('down'));
  await new AttemptLaunchService(down, down).launch('story', 'attempt');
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
  const launcher = new AttemptLaunchService(
    (attemptId) => {
      done.push(`start ${attemptId}`);
      return Promise.resolve();
    },
    (storyId) => void done.push(`notify ${storyId}`),
  );
  await launcher.launch('story', 'attempt');
  assert.deepEqual(done.splice(0), ['start attempt', 'notify story']);
  await launcher.announce('story');
  assert.deepEqual(done, ['notify story']);
});
