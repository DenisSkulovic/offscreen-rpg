import type { UsageErrorCode, Result } from './contracts.js';

export function refused<T = never>(code: UsageErrorCode): Result<T> {
  return { kind: 'refused', code };
}

export function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}