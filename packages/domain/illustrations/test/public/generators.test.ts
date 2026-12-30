// Specification: the generator that draws (IL-14).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { createIllustrationGenerators } from '../../src/illustration-generators.module.js';

it('IL-14 the scripted image is complete half a second after its submission', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { scripted } = createIllustrationGenerators('development');
  const read = async (now: number) => {
    vi.setSystemTime(now);
    const status = await scripted?.status(
      'scripted-1000-256x256-00000000-0000-4000-8000-000000000000',
    );
    return status?.kind;
  };
  assert.deepEqual(
    [await read(1_249), await read(1_499), await read(1_500)],
    ['queued', 'running', 'completed'],
  );
});
