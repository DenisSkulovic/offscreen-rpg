// The supplier's record of one earlier call (CONTRACT, Supplier evidence): one bounded read, taken as
// its cost only when the record is of that call, its model and its host. The cost is kept as the exact
// text the supplier wrote, never through a floating-point number.
import type { Transport } from './transport.js';
import { validateUsdDecimalLexeme } from './usd-decimal.js';

/** Bounds of one read (MOD-31). */
const RECORD_BYTES = 64 * 1024;
const REQUEST_MS = 5_000;

/** Route provider slugs whose record names differ, verified on this account; no fuzzy or alias matching. */
const VERIFIED_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
};

/** The call whose record is read. */
export interface ChargedCall {
  readonly effectId: string;
  readonly model: string;
  /** The execution host it was routed to; null when that was not recorded. */
  readonly host: string | null;
}

export type ChargeRecord =
  | { readonly kind: 'cost'; readonly costUsd: string }
  /** The record names another model or host than the call's. */
  | { readonly kind: 'other_identity'; readonly reason: 'model' | 'host' }
  | {
      readonly kind: 'unavailable';
      /** A fixed label, or `http-` and the status. */
      readonly reason: string;
    };

type Row = Readonly<Record<string, unknown>>;

const unavailable = (reason: string): ChargeRecord => ({
  kind: 'unavailable',
  reason,
});

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The response text, or undefined when it is larger than the record bound. */
async function boundedText(response: Response): Promise<string | undefined> {
  if (response.body === null) {
    return '';
  }
  const parts: Uint8Array[] = [];
  let received = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    received += chunk.byteLength;
    if (received > RECORD_BYTES) {
      return undefined;
    }
    parts.push(chunk);
  }
  return utf8.decode(Buffer.concat(parts));
}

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
function judge(text: string, call: ChargedCall): ChargeRecord {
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

/** MOD-22, MOD-24: reads the supplier's record of an earlier call once; it never throws. */
export async function readCharge(
  transport: Pick<Transport, 'readGeneration'>,
  call: ChargedCall,
  signal: AbortSignal,
): Promise<ChargeRecord> {
  let text: string | undefined;
  try {
    const response = await transport.readGeneration(
      call.effectId,
      AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
    );
    if (response === undefined) {
      return unavailable('no-provider');
    }
    if (!response.ok) {
      if (response.body !== null) {
        void response.body.cancel().catch(() => undefined);
      }
      return unavailable(`http-${String(response.status)}`);
    }
    text = await boundedText(response);
  } catch (error) {
    // The decoder's own error; a failed or aborted read is any other.
    return unavailable(
      error instanceof TypeError &&
        'code' in error &&
        error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA'
        ? 'malformed'
        : 'read-failed',
    );
  }
  return text === undefined ? unavailable('too-large') : judge(text, call);
}
