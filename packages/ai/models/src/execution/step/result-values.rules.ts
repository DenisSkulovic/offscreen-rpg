// What a native result's values are taken for: plain JSON, and a quantity and cost that are not trusted as typed.
import type { LaneCost, LaneJson, LaneQuantity } from './step-result.types.js';

function observedQuantity(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q >= 0;
}

export function isLaneJson(value: unknown, depth = 0): value is LaneJson {
  if (depth > 32) {
    return false;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  const children = jsonChildren(value);
  return children?.every((child) => isLaneJson(child, depth + 1)) === true;
}

function jsonChildren(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) {
    return value as unknown[];
  }
  return isPlainObject(value) ? Object.values(value) : undefined;
}

function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function sanitizeQuantity(q: unknown): LaneQuantity {
  if (typeof q !== 'object' || q === null || !('state' in q)) {
    return { state: 'unresolved' };
  }
  if (q.state === 'absent') {
    return { state: 'absent' };
  }
  if (q.state === 'known' && 'value' in q && observedQuantity(q.value)) {
    return { state: 'known', value: q.value };
  }
  return { state: 'unresolved' };
}
export function sanitizeCost(c: unknown): LaneCost {
  if (typeof c !== 'object' || c === null || !('state' in c)) {
    return { state: 'unresolved' };
  }
  if (c.state === 'absent') {
    return { state: 'absent' };
  }
  if (c.state === 'known' && 'value' in c && typeof c.value === 'string') {
    return { state: 'known', value: c.value };
  }
  return { state: 'unresolved' };
}
