// MOD-22: what a supplier's record says of one call. The cost is kept as the exact text the supplier wrote,
// never through a floating-point number.
import type { ChargedCall, ChargeRecord } from './charge-record.types.js';
import { validateUsdDecimalLexeme } from './usd-decimal.rules.js';

/** Route provider slugs whose record names differ, verified on this account; no fuzzy or alias matching. */
const VERIFIED_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
};

type Row = Readonly<Record<string, unknown>>;

export const unavailable = (reason: string): ChargeRecord => ({
  kind: 'unavailable',
  reason,
});

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The JSON value with the cost as its source text; undefined when it is not JSON. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text, (key, value, context?: { source?: unknown }) =>
      key === 'total_cost' && typeof context?.source === 'string'
        ? { lexeme: context.source }
        : (value as unknown),
    );
  } catch {
    return undefined;
  }
}

/** The record's cost; a string is not a number, and its source text keeps its quotes. */
function costOf(cost: unknown): ChargeRecord {
  if (cost === undefined || !isRow(cost) || cost.lexeme === 'null') {
    return unavailable('no-cost');
  }
  try {
    return {
      kind: 'cost',
      costUsd: validateUsdDecimalLexeme(String(cost.lexeme)),
    };
  } catch {
    return unavailable('invalid-cost');
  }
}

const namesItsCall = (
  row: unknown,
): row is Row & { id: string; model: string; provider_name: string } =>
  isRow(row) &&
  [row.id, row.model, row.provider_name].every((v) => typeof v === 'string');

/** MOD-22: what the record says of this call. */
export function judgeRecord(text: string, call: ChargedCall): ChargeRecord {
  const parsed = parse(text);
  if (!isRow(parsed)) {
    return unavailable('malformed');
  }
  const row = parsed.data;
  if (!namesItsCall(row)) {
    return unavailable('incomplete');
  }
  if (row.id !== call.effectId) {
    return unavailable('other-record');
  }
  if (row.model !== call.model) {
    return { kind: 'other_identity', reason: 'model' };
  }
  const host = call.host && (VERIFIED_PROVIDER_NAMES[call.host] ?? call.host);
  if (row.provider_name !== host) {
    return { kind: 'other_identity', reason: 'host' };
  }
  return row.is_byok === false ? costOf(row.total_cost) : unavailable('byok');
}
