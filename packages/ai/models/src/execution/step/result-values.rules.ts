import type {
  NativeCost,
  PlainJson,
  NativeQuantity,
} from './step-result.types.js';

export function isPlainJson(value: unknown, depth = 0): value is PlainJson {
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
  return children?.every((child) => isPlainJson(child, depth + 1)) === true;
}

export function sanitizeQuantity(quantity: unknown): NativeQuantity {
  if (
    typeof quantity !== 'object' ||
    quantity === null ||
    !('state' in quantity)
  ) {
    return { state: 'unresolved' };
  }
  if (quantity.state === 'absent') {
    return { state: 'absent' };
  }
  if (
    quantity.state === 'known' &&
    'value' in quantity &&
    isQuantity(quantity.value)
  ) {
    return { state: 'known', value: quantity.value };
  }
  return { state: 'unresolved' };
}

export function sanitizeCost(cost: unknown): NativeCost {
  if (typeof cost !== 'object' || cost === null || !('state' in cost)) {
    return { state: 'unresolved' };
  }
  if (cost.state === 'absent') {
    return { state: 'absent' };
  }
  if (
    cost.state === 'known' &&
    'value' in cost &&
    typeof cost.value === 'string'
  ) {
    return { state: 'known', value: cost.value };
  }
  return { state: 'unresolved' };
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

function isQuantity(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
