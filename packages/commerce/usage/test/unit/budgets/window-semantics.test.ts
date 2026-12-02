import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  containsDispatch,
  periodAt,
  WindowSemanticsError,
} from '../../../src/budgets/window-semantics.js';

const ANCHOR = '2020-01-01T00:00:00.000Z';
const anchorMs = Date.parse(ANCHOR);

const fixedWindow = {
  kind: 'fixed' as const,
  durationSeconds: 3_600,
  anchorUtc: ANCHOR,
};

const rollingWindow = {
  kind: 'rolling' as const,
  durationSeconds: 1,
};

test('fixed period start is inclusive and end exclusive', () => {
  const period = periodAt(fixedWindow, anchorMs);
  const nowMs = anchorMs + 3_600_000;
  assert.equal(period.kind, 'fixed');
  if (period.kind !== 'fixed') return;

  assert.equal(period.startMs, anchorMs);
  assert.equal(period.endMs, anchorMs + 3_600_000);

  assert.equal(containsDispatch(fixedWindow, period, period.startMs, nowMs), true);
  assert.equal(
    containsDispatch(fixedWindow, period, period.endMs - 1, nowMs),
    true,
  );
  assert.equal(containsDispatch(fixedWindow, period, period.endMs, nowMs), false);
  assert.equal(
    containsDispatch(fixedWindow, period, period.startMs - 1, nowMs),
    false,
  );
});

test('fixed window rolls forward with explicit now', () => {
  const nowMs = anchorMs + 5 * 3_600_000;
  const period = periodAt(fixedWindow, nowMs);
  assert.equal(period.kind, 'fixed');
  if (period.kind !== 'fixed') return;

  assert.equal(period.startMs, anchorMs + 5 * 3_600_000);
  assert.equal(period.endMs, anchorMs + 6 * 3_600_000);
});

test('rolling cutoff equality is excluded and now is included', () => {
  const nowMs = 5_000;
  const period = periodAt(rollingWindow, nowMs);
  assert.equal(period.kind, 'rolling');
  if (period.kind !== 'rolling') return;

  assert.equal(period.cutoffMs, 4_000);
  assert.equal(period.nowMs, nowMs);

  assert.equal(containsDispatch(rollingWindow, period, 4_000, nowMs), false);
  assert.equal(containsDispatch(rollingWindow, period, 4_001, nowMs), true);
  assert.equal(containsDispatch(rollingWindow, period, 5_000, nowMs), true);
});

test('containsDispatch rejects dispatch after now', () => {
  const nowMs = 10_000;
  const period = periodAt(rollingWindow, nowMs);
  assert.throws(
  () => containsDispatch(rollingWindow, period, nowMs + 1, nowMs),
    WindowSemanticsError,
  );
});

test('periodAt rejects unsafe instants', () => {
  assert.throws(() => periodAt(rollingWindow, Number.NaN), WindowSemanticsError);
  assert.throws(
    () => periodAt(rollingWindow, Number.MAX_SAFE_INTEGER + 1),
    WindowSemanticsError,
  );
});

test('containsDispatch rejects mismatched period kind', () => {
  const nowMs = 5_000;
  const rollingPeriod = periodAt(rollingWindow, nowMs);
  assert.throws(
    () => containsDispatch(fixedWindow, rollingPeriod, 4_500, nowMs),
    WindowSemanticsError,
  );
});