import { proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities.js';

const { ping } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5s',
  scheduleToCloseTimeout: '15s',
  retry: { maximumAttempts: 2 },
});

const { holdProbe } = proxyActivities<typeof activities>({
  startToCloseTimeout: '25s',
  scheduleToCloseTimeout: '70s',
  heartbeatTimeout: '5s',
  retry: { maximumAttempts: 2, initialInterval: '1s' },
});

export async function workerProbe(): Promise<string> {
  return ping();
}

export async function workerHoldProbe(): Promise<number> {
  return holdProbe();
}