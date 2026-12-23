// Specification: the texts of a call are stored and found by the text store the services receive
// (MEX-2, MEX-17), with the database scripted.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { createUsageServices } from '@offscreen/usage/composition';
import { CallBudgetService } from '../../src/calls/budget/call-budget.service.js';
import { ModelCallService } from '../../src/calls/model-call.service.js';
import { CallTraceState } from '../../src/calls/record/call-trace.state.js';
import { ModelCallRepository } from '../../src/calls/record/model-call.repository.js';
import { CallTelemetryClient } from '../../src/telemetry/call-telemetry.client.js';
import { ATTEMPT, RESULT_TEXT, SCOPE, callRow, scenario } from './harness.js';

const DIGEST = 'a'.repeat(64);

describe('the texts of a call', () => {
  it('MEX-17 an accepted result is read from the text store, in the scope of the call', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          state: 'accepted',
          usageAttemptId: ATTEMPT,
          resultTextId: RESULT_TEXT,
          resultDigest: DIGEST,
        }),
      },
    });
    const asked: unknown[] = [];
    const texts: Pick<TextStoreService, 'readTexts'> = {
      readTexts: (_executor, scopeId, ids) => {
        asked.push([scopeId, ids]);
        return Promise.resolve([
          { id: RESULT_TEXT, state: 'present', text: 'kept', digest: DIGEST },
        ]);
      },
    };
    const budget = new CallBudgetService(
      s.deps.db,
      createUsageServices(),
      new ModelCallRepository(s.deps.db),
      new CallTelemetryClient(),
      texts,
    );

    const result = await budget.recover(s.input, new CallTraceState(s.input));

    assert.equal(result.kind === 'accepted' && result.resultText, 'kept');
    assert.deepEqual(asked, [[SCOPE, [RESULT_TEXT]]]);
  });

  it('MEX-2 an input the erased scope takes no more is encoded before the lock and never sent', async () => {
    const s = await scenario();
    const steps: string[] = [];
    const texts: Pick<
      TextStoreService,
      'prepareText' | 'isScopeErased' | 'putTexts' | 'readTexts'
    > = {
      prepareText: (text) => {
        steps.push('prepare');
        return Promise.resolve({ text, digest: DIGEST, byteLength: 1 });
      },
      putTexts: () => {
        steps.push('put');
        return Promise.resolve({ erased: true, ids: [RESULT_TEXT] });
      },
      isScopeErased: () => Promise.resolve(true),
      readTexts: () => Promise.resolve([]),
    };
    const rows = new ModelCallRepository(s.deps.db);
    const budget = new CallBudgetService(
      s.deps.db,
      createUsageServices(),
      rows,
      new CallTelemetryClient(),
      texts,
    );
    const calls = new ModelCallService(
      s.deps.db,
      rows,
      budget,
      s.deps.clock,
      texts,
    );

    const result = await calls.runModelCall(s.deps.invoker, s.input);

    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.deepEqual(steps, ['prepare', 'put']);
    assert.equal(s.seen.invoked, 0);
  });
});
