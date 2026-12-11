// D1: Temporal orchestrates; one Activity runs the whole mission (either framework). No per-step Activities.
// The workflow never retries blindly: after a lost or failed attempt it asks the journal what is safe.
import { proxyActivities } from '@temporalio/workflow';

const { runMissionActivity, inspectMission } = proxyActivities({
  startToCloseTimeout: '2 minutes',
  heartbeatTimeout: '2 seconds',
  retry: { maximumAttempts: 1 },
});

export async function missionWorkflow(args) {
  const attempts = [];
  for (let i = 0; i < 3; i++) {
    try {
      const r = await runMissionActivity(args);
      attempts.push(r.status);
      if (r.status !== 'failed') return { ...r, attempts };
    } catch {
      attempts.push('activity-lost');
    }
    const state = await inspectMission(args); // 'resume' only when nothing is ambiguous
    if (state !== 'resume') return { status: state, attempts };
  }
  return { status: 'gave-up', attempts };
}
