// The delivery check of an accepted call (MEX-17): what a replay may return.
import { sql } from 'drizzle-orm';
import { usageOf } from '@offscreen/usage/composition';
import { readTexts } from '@offscreen/text-versioning/store';
import { committed } from './store.js';
import { noteUnresolved } from './telemetry.js';
import type { Call, ModelCallResult } from './types.js';

/** The committed result of the call, only when Usage still reports that exact attempt clear and the text is not erased (MEX-17). */
export async function resolveAccepted(call: Call): Promise<ModelCallResult> {
  const { deps, input, row } = call;
  const usage = usageOf(deps);
  const { resultTextId, resultDigest } = row;
  if (resultTextId === null || resultDigest === null) {
    return { kind: 'held' };
  }
  const [found] = await readTexts(deps.db, input.scope.id, [resultTextId]);
  if (found?.state !== 'present' || found.text === undefined) {
    noteUnresolved('result-unavailable');
    return { kind: 'held' };
  }
  const resultText = found.text;
  const clear = committed(
    await usage.financeTransaction(deps.db, async (tx, fin) => {
      const clearance = await usage.attemptClearance(tx, fin, {
        operationId: input.operationId,
        attemptKey: row.reservationKey,
        binding: input.execution,
      });
      const { rows: still } = await tx.execute(sql`
        select 1 from model_call c
        join stored_text t on t.scope_id = c.scope_id and t.id = c.result_text_id
        where c.id = ${row.id} and c.state = 'accepted'
          and c.result_text_id = ${resultTextId} and t.erased_at is null`);
      return clearance.status === 'clear' && still.length > 0;
    }),
    'the delivery check',
  );
  if (!clear) {
    noteUnresolved('result-unavailable');
    return { kind: 'held' };
  }
  return { kind: 'accepted', callId: row.id, digest: resultDigest, resultText };
}
