import {
  ApplicationFailure,
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';

export type ProbeMode = 'normal' | 'retry-once' | 'hold-after-activity';

const release = defineSignal('execution-probe-release');

const activities = proxyActivities<{ probeActivity(mode: ProbeMode): Promise<string> }>({
  startToCloseTimeout: '5s',
  scheduleToCloseTimeout: '15s',
  retry: { maximumAttempts: 2, initialInterval: '1s' },
});

function assertMode(mode: unknown): asserts mode is ProbeMode {
  if (mode !== 'normal' && mode !== 'retry-once' && mode !== 'hold-after-activity') {
    throw ApplicationFailure.create({
      message: 'unrecognized-probe-mode',
      type: 'unrecognized-probe-mode',
      nonRetryable: true,
    });
  }
}

/** Harness-only Workflow for the plain native integration suite. No Workflow retry. */
export async function executionProbeV1(mode: ProbeMode): Promise<string> {
  assertMode(mode);
  let released = false;
  if (mode === 'hold-after-activity') {
    setHandler(release, () => {
      released = true;
    });
  }
  const result = await activities.probeActivity(mode);
  if (mode === 'hold-after-activity') await condition(() => released);
  return result;
}
