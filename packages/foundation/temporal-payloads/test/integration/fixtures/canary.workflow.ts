import { proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities.ts';

const { echo, parkWithHeartbeat, failWith } = proxyActivities<
  typeof activities
>({
  startToCloseTimeout: '1 minute',
  heartbeatTimeout: '1 minute',
  retry: { maximumAttempts: 1 },
});

export async function canaryWorkflow(canary: string): Promise<string> {
  await echo(canary);
  await parkWithHeartbeat(canary);
  try {
    await failWith(canary);
  } catch {
    // the failure is the observed artifact
  }
  return canary;
}

export async function largeWorkflow(blob: string): Promise<string> {
  return await echo(blob);
}
