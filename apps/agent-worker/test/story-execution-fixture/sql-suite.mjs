// D06 E1 fixed SQL suite (15 T03). The 14 runner imports ONLY this module for suite `sql` (fixed table in
// story-execution-qualification.mjs); no module path comes from the CLI. Scenario modules are statically imported
// in one fixed order, each runs on the one admitted composition/database/namespace (no reset, no delete) and each
// scenario module asserts its own armed fault edges are consumed. No native members exist on this suite.
import * as schemaOutbox from './sql-schema-outbox.mjs';
import * as dispatch from './sql-dispatch.mjs';
import * as custody from './sql-custody.mjs';
import * as publication from './sql-publication.mjs';

export const SUITE_ID = 'sql';
export const SQL_SCENARIOS = Object.freeze([
  schemaOutbox,
  dispatch,
  custody,
  publication,
]);

export async function run(ctx) {
  if (ctx?.suite !== SUITE_ID || typeof ctx.check !== 'function')
    throw new Error('scenario check failed: sql suite context');
  ctx.check('sql suite has no native members', ctx.relayOnce === null);
  for (const scenario of SQL_SCENARIOS) {
    if (ctx.signal?.aborted) throw new Error('scenario check failed: aborted');
    if (typeof scenario.run !== 'function')
      throw new Error('scenario check failed: scenario module run');
    await scenario.run(ctx);
    ctx.controller.assertConsumed();
  }
}

export default run;
