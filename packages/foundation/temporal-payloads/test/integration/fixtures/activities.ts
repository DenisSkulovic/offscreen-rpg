import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';

export const gate: { release?: () => void; parked?: () => void } = {};

export function echo(value: string): Promise<string> {
  return Promise.resolve(value);
}

export async function parkWithHeartbeat(canary: string): Promise<void> {
  Context.current().heartbeat({ canary });
  gate.parked?.();
  await new Promise<void>((resolve) => {
    gate.release = resolve;
  });
}

export function failWith(canary: string): Promise<void> {
  return Promise.reject(
    ApplicationFailure.nonRetryable(
      `failure carries ${canary}`,
      'CanaryFailure',
    ),
  );
}
