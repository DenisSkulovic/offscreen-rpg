import type { UsageWindowDefinition } from './usage-policy.js';

type FixedWindow = Extract<UsageWindowDefinition['window'], { kind: 'fixed' }>;
type RollingWindow = Extract<UsageWindowDefinition['window'], { kind: 'rolling' }>;

export type WindowPeriodV1 =
  | {
      kind: 'fixed';
      startMs: number;
      endMs: number;
    }
  | {
      kind: 'rolling';
      cutoffMs: number;
      nowMs: number;
    };

export class WindowSemanticsError extends Error {
  constructor() {
    super('window_semantics_invalid');
  }
}

function assertSafeInstant(value: number): void {
  if (!Number.isSafeInteger(value) || !Number.isFinite(value)) {
    throw new WindowSemanticsError();
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new WindowSemanticsError();
  }
}

function parseAnchorUtc(anchorUtc: string): number {
  const anchorMs = Date.parse(anchorUtc);
  if (!Number.isSafeInteger(anchorMs) || Number.isNaN(anchorMs)) {
    throw new WindowSemanticsError();
  }
  return anchorMs;
}

export function periodAt(
  window: UsageWindowDefinition['window'],
  nowMs: number,
): WindowPeriodV1 {
  assertSafeInstant(nowMs);
  if (window.kind === 'rolling') {
    const durationMs = window.durationSeconds * 1000;
    if (!Number.isSafeInteger(durationMs)) {
      throw new WindowSemanticsError();
    }
    const cutoffMs = nowMs - durationMs;
    return { kind: 'rolling', cutoffMs, nowMs };
  }
  const durationMs = (window as FixedWindow).durationSeconds * 1000;
  const anchorMs = parseAnchorUtc((window as FixedWindow).anchorUtc);
  if (!Number.isSafeInteger(durationMs)) {
    throw new WindowSemanticsError();
  }
  const elapsed = nowMs - anchorMs;
  const periodIndex = Math.floor(elapsed / durationMs);
  const startMs = anchorMs + periodIndex * durationMs;
  const endMs = startMs + durationMs;
  return { kind: 'fixed', startMs, endMs };
}

export function containsDispatch(
  window: UsageWindowDefinition['window'],
  period: WindowPeriodV1,
  dispatchAtMs: number,
  nowMs: number,
): boolean {
  assertSafeInstant(nowMs);
  assertSafeInstant(dispatchAtMs);
  if (dispatchAtMs > nowMs) {
    throw new WindowSemanticsError();
  }
  if (window.kind === 'fixed') {
    if (period.kind !== 'fixed') {
      throw new WindowSemanticsError();
    }
    return dispatchAtMs >= period.startMs && dispatchAtMs < period.endMs;
  }
  if (period.kind !== 'rolling') {
    throw new WindowSemanticsError();
  }
  return dispatchAtMs > period.cutoffMs && dispatchAtMs <= period.nowMs;
}

export function normalizeFixedAnchorUtc(anchorUtc: string): string {
  const anchorMs = parseAnchorUtc(anchorUtc);
  return new Date(anchorMs).toISOString();
}