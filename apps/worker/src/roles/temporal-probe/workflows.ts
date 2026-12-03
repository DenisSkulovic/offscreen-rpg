import { proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities.js';

const { ping } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5s',
  scheduleToCloseTimeout: '15s',
  retry: { maximumAttempts: 2 },
});

export async function workerProbe(): Promise<string> {
  return ping();
}