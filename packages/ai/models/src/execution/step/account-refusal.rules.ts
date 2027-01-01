import { field, isObject } from './continuation.rules.js';
import type { AccountRefusal } from './step-result.types.js';

/** OpenRouter's documented `error.metadata.limit_source` of a 402 that passes once the calls in progress settle. */
const IN_FLIGHT = 'openrouter_in_flight_budget';

/** Whether an error answer refuses the account that pays for the call, and why (MOD-188). */
export function findAccountRefusal(
  status: number | undefined,
  body: string | undefined,
): AccountRefusal | undefined {
  if (status === 401) {
    return 'key_rejected';
  }
  if (status !== 402) {
    return undefined;
  }
  return readLimitSource(body) === IN_FLIGHT
    ? 'in_flight_budget'
    : 'credit_short';
}

/** The one field read of the supplier's error; nothing else of it is kept. */
function readLimitSource(body: string | undefined): unknown {
  try {
    const parsed: unknown = JSON.parse(body ?? '');
    const error = isObject(parsed) ? field(parsed, 'error') : undefined;
    const metadata = isObject(error) ? field(error, 'metadata') : undefined;
    return isObject(metadata) ? field(metadata, 'limit_source') : undefined;
  } catch {
    return 'unreadable_body';
  }
}
