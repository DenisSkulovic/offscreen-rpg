// D06 E1 fixed NATIVE suite (16 T03). The 14 runner imports ONLY this module for suites transport/recovery/joint
// (fixed table SUITE_MODULES in story-execution-qualification.mjs); no module path comes from the CLI. Scenario
// modules are statically imported in one fixed order; the exact admitted `ctx.suite` selects the fixed scenario
// list. Each scenario module's metadata.suite is its FAMILY ('native' or its own suite id) and is never a selector.
import * as nativeTransport from './native-transport.mjs';
import * as nativeRecovery from './native-recovery.mjs';
import * as nativeJoint from './native-joint.mjs';

export const NATIVE_SUITE_IDS = Object.freeze([
  'transport',
  'recovery',
  'joint',
]);
export const NATIVE_SCENARIOS = Object.freeze({
  transport: Object.freeze([nativeTransport]),
  recovery: Object.freeze([nativeRecovery]),
  joint: Object.freeze([nativeJoint]),
});

export async function run(ctx) {
  if (!NATIVE_SUITE_IDS.includes(ctx?.suite) || typeof ctx.check !== 'function')
    throw new Error('scenario check failed: native suite context');
  const list = NATIVE_SCENARIOS[ctx.suite];
  if (list.length === 0)
    throw new Error('scenario check failed: native scenario not built');
  ctx.check('native suite has native members', ctx.relayOnce !== null);
  for (const scenario of list) {
    if (ctx.signal?.aborted) throw new Error('scenario check failed: aborted');
    if (typeof scenario.run !== 'function')
      throw new Error('scenario check failed: scenario module run');
    await scenario.run(ctx);
    ctx.controller.assertConsumed();
  }
}

export default run;
