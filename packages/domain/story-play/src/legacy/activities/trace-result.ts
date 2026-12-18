import type { ActivityTrace, StoryPlayActivities } from './types.js';

export type ActivityName = keyof StoryPlayActivities;

export type Said = Pick<ActivityTrace, 'outcome'> &
  Partial<Pick<ActivityTrace, 'failed' | 'attemptId' | 'try' | 'holdReason'>>;

/** A field of a returned value, read without assuming its shape. */
export function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

export function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

/** The `kind` a result carries; a result without one says `unknown`. */
export function kindOf(result: unknown): string {
  return textOf(fieldOf(result, 'kind')) ?? 'unknown';
}

const RECONCILE_CHANGES = [
  'started',
  'openingsAdmitted',
  'holdsResolved',
  'attemptsClosed',
  'sealsPublished',
  'executionsDeleted',
] as const;

/** What a recovered step says; `try` names the step's last try. */
export function recoveredSaid(result: unknown): Said {
  const kind = kindOf(result);
  if (kind === 'absent') {
    return { outcome: 'completed' };
  }
  const outcome =
    {
      unsent: 'completed',
      unknown: 'unknown',
      'content-erased': 'failed',
      terminal: textOf(fieldOf(result, 'status')) ?? 'unknown',
    }[kind] ?? 'unknown';
  return { outcome, try: numberOf(fieldOf(result, 'try')) };
}

/** What an opening advance says. */
export function openingSaid(result: unknown): Said {
  const status = textOf(fieldOf(result, 'status'));
  if (status === 'admitted' || status === 'exists') {
    return {
      outcome: 'completed',
      attemptId: textOf(fieldOf(result, 'attemptId')),
    };
  }
  if (status === 'blocked') {
    return { outcome: 'held' };
  }
  return { outcome: status === 'refused' ? 'refused' : 'completed' };
}

/** What a reconcile report says; nothing when it changed nothing and failed nothing. */
export function reconcileSaid(result: unknown): Said | undefined {
  if (
    RECONCILE_CHANGES.some((key) => (numberOf(fieldOf(result, key)) ?? 0) > 0)
  ) {
    return { outcome: 'completed' };
  }
  return (numberOf(fieldOf(result, 'failed')) ?? 0) > 0
    ? { outcome: 'failed', failed: true }
    : undefined;
}
