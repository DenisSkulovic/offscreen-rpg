import { expect, test } from 'vitest';
import { makeContext, stopTime } from '../../../test/fixtures/invocation.js';
import { SETTINGS } from '../../../test/fixtures/settings.js';
import { stepRequest } from '../../../test/fixtures/step.js';
import { createModelServices } from '../models.module.js';
import { createScriptedReply } from './scripted-reply.mapper.js';
import type { ScriptedReply } from './scripted-reply.mapper.js';

/** What a step reads when the scripted supplier answers it with this reply. */
async function invoke(reply: ScriptedReply) {
  stopTime();
  const { steps } = createModelServices({
    settings: {
      ...SETTINGS,
      supplier: 'scripted',
      providerId: reply.provider,
      modelId: reply.model,
    },
    transport: { kind: 'scripted', script: () => createScriptedReply(reply) },
  });
  return await steps.invoke(stepRequest(), makeContext());
}

test('MOD-211 a step reads the calls, tokens, cost and effect id of a scripted reply', async () => {
  const calls = [
    { name: 'read_record', input: { id: 'bell' } },
    { name: 'write_note', input: { text: 'The "third" bell.' } },
  ];

  const outcome = await invoke({
    id: 'gen-1',
    model: 'e2e/scripted',
    provider: 'e2e-provider',
    tokens: { input: 40, output: 7 },
    costUsd: 0.000123,
    calls,
  });

  expect(outcome).toMatchObject({
    result: {
      kind: 'proposals',
      calls: calls.map(({ name, input }) => ({ toolName: name, input })),
    },
    evidence: {
      effectIds: ['gen-1'],
      usage: { input: 40, output: 7 },
      cost: '0.000123',
      finishReason: 'tool-calls',
    },
  });
});
