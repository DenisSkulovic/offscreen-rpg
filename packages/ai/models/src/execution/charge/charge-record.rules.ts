import type { ChargedCall, ChargeRecord } from './charge-record.types.js';
import { validateUsdDecimalLexeme } from './usd-decimal.rules.js';

type Row = Readonly<Record<string, unknown>>;
interface NamedRow extends Row {
  readonly id: string;
  readonly model: string;
  readonly provider_name: string;
}

/** Route provider slugs whose record names differ, verified on this account; no fuzzy or alias matching. */
const VERIFIED_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
};

/** What a supplier's record says of one call, its cost as the exact text the supplier wrote (MOD-22, MOD-130). */
export function judgeRecord(text: string, call: ChargedCall): ChargeRecord {
  let parsed: unknown;
  try {
    parsed = parseKeepingCost(text);
  } catch {
    return { kind: 'unavailable', code: 'malformed' };
  }
  if (!isRow(parsed)) {
    return { kind: 'unavailable', code: 'malformed' };
  }
  const row = parsed.data;
  if (!isNamedRow(row)) {
    return { kind: 'unavailable', code: 'incomplete' };
  }
  if (row.id !== call.effectId) {
    return { kind: 'unavailable', code: 'other_record' };
  }
  if (row.model !== call.model) {
    return { kind: 'other_identity', code: 'model' };
  }
  // A host that was not recorded equals no record's name (MOD-132).
  const host =
    call.host === null
      ? null
      : (VERIFIED_PROVIDER_NAMES[call.host] ?? call.host);
  if (row.provider_name !== host) {
    return { kind: 'other_identity', code: 'host' };
  }
  return row.is_byok === false
    ? toCost(row.total_cost)
    : { kind: 'unavailable', code: 'byok' };
}

/** The JSON value with the cost as its source text, which a floating-point number would lose. */
function parseKeepingCost(text: string): unknown {
  return JSON.parse(
    text,
    (key, value: unknown, context?: { readonly source?: unknown }) =>
      key === 'total_cost' && typeof context?.source === 'string'
        ? { lexeme: context.source }
        : value,
  );
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNamedRow(row: unknown): row is NamedRow {
  return (
    isRow(row) &&
    [row.id, row.model, row.provider_name].every(
      (value) => typeof value === 'string',
    )
  );
}

/** A cost written as a string is no number: its source text keeps its quotes, so it is refused. */
function toCost(cost: unknown): ChargeRecord {
  if (!isRow(cost) || cost.lexeme === 'null') {
    return { kind: 'unavailable', code: 'no_cost' };
  }
  try {
    return {
      kind: 'cost',
      costUsd: validateUsdDecimalLexeme(String(cost.lexeme)),
    };
  } catch {
    return { kind: 'unavailable', code: 'invalid_cost' };
  }
}
