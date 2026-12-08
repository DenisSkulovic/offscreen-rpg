import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';

export const gate: { release?: () => void; parked?: () => void } = {};

export async function echo(value: string): Promise<string> {
  return value;
}

export async function parkWithHeartbeat(canary: string): Promise<void> {
  Context.current().heartbeat({ canary });
  gate.parked?.();
  await new Promise<void>((resolve) => {
    gate.release = resolve;
  });
}

export async function failWith(canary: string): Promise<void> {
  throw ApplicationFailure.nonRetryable(
    `failure carries ${canary}`,
    'CanaryFailure',
  );
}
