// The scripted writer on the Storyteller's own framing of a step, from the built package, with the
// call log of the end-to-end stack.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished, test, vi } from 'vitest';
import { composeOrientation } from '../../packages/domain/storyteller/dist/src/index.js';
import { script } from './scripted-model.ts';
import { attempt, framesOf, request } from './tests/scripted-replies.ts';

type Task = Parameters<typeof composeOrientation>[1]['task'];

const firstMessage = (task: Task) =>
  composeOrientation(
    { instructions: 'Write plainly.', hasSkills: false },
    {
      direction: 'A lamp.',
      task,
      atHand: [],
      references: [],
      limits: { steps: 40 },
    },
  ).userInput;

test.each<[string, Task, number]>([
  ['an opening', { kind: 'opening' }, 2],
  [
    'a continuation',
    {
      kind: 'continuation',
      latestPassage: 'Once.',
      latestScene: '"neutral"',
      latestNumber: 1,
      chosenOption: 'Go on',
    },
    1,
  ],
])(
  'DEV-17 DEV-47 the writer tells the Storyteller’s two tasks apart, and counts calls in its log: %s',
  async (_, task, documents) => {
    const folder = mkdtempSync(join(tmpdir(), 'scripted-model-'));
    onTestFinished(() => {
      rmSync(folder, { recursive: true, force: true });
    });
    const log = join(folder, 'calls.log');
    vi.stubEnv('OFFSCREEN_E2E_MODEL_LOG', log);
    const { writes, proposal } = await attempt(script, firstMessage(task));
    assert.equal(writes.length, documents);
    assert.match(proposal.passage.text, /Scripted reply 2\./);
    assert.match(readFileSync(log, 'utf8'), /^\d+\n\d+\n$/);
  },
);

test('DEV-17 the writer answers the Storyteller’s setup with documents and no passage', async () => {
  const userInput = firstMessage({ kind: 'setup' });
  const frames = await framesOf(script(request(userInput, { results: 2 })));
  const [submitted] = frames.flatMap(({ choices }) =>
    choices.flatMap(({ delta }) => delta.tool_calls),
  );
  const sent: unknown = JSON.parse(submitted?.function.arguments ?? 'null');
  assert.ok(typeof sent === 'object' && sent !== null);
  assert.deepEqual(Object.keys(sent).sort(), ['atHand', 'publish']);
});
