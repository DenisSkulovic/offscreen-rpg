import type { ToolOutcome } from '../ports/ports.types.js';
import { recoverableOutcome } from './input-check.rules.js';
import { LocalToolRefusal } from './invocation.errors.js';

/** What a thrown error means once the effect is known. */
export function thrownOutcome(
  thrown: unknown,
  effect: 'none' | 'applied',
): ToolOutcome {
  if (!(thrown instanceof LocalToolRefusal)) {
    return { kind: 'failed', code: 'operation-error', effect };
  }
  if (effect === 'applied') {
    return { kind: 'failed', code: 'operation-refused-after-effect', effect };
  }
  return thrown.refusal === 'recoverable'
    ? recoverableOutcome(thrown.code, thrown.detail)
    : { kind: thrown.refusal, code: thrown.code, effect: 'none' };
}
