const textEncoder = new TextEncoder();

export const MAX_RESPONSE_BODY_BYTES = 65_536;
export const MAX_JSON_DEPTH = 32;
export const MAX_JSON_VALUES = 4096;
export const MAX_COST_LEXEME_CHARS = 64;
export const MAX_COST_EXPONENT = 18;
export const MAX_COST_MANTISSA_DIGITS = 32;
export const MAX_SQL_BIGINT = 9_223_372_036_854_775_807n;
export const MICROUSD_SCALE_EXPONENT = 6;

export class DecimalParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecimalParseError';
  }
}

export type NumericLexemePath = string;

export type BoundedJsonParseResult = Readonly<{
  value: unknown;
  numericLexemes: ReadonlyMap<NumericLexemePath, string>;
}>;

export type CostMicrousdResult =
  | Readonly<{ kind: 'valid'; costLexeme: string; chargedMicrousd: bigint }>
  | Readonly<{ kind: 'invalid' }>
  | Readonly<{ kind: 'unrepresentable' }>;

function refuse(message: string): never {
  throw new DecimalParseError(message);
}

function isJsonWhitespace(code: string): boolean {
  return code === ' ' || code === '\t' || code === '\r' || code === '\n';
}

function skipJsonWhitespace(text: string, index: number): number {
  let position = index;
  while (position < text.length && isJsonWhitespace(text[position] as string)) {
    position += 1;
  }
  return position;
}

/** Bound whole response to 64 KiB and decode with fatal UTF-8. */
export function boundResponseBody(bytes: Uint8Array): string {
  if (bytes.length > MAX_RESPONSE_BODY_BYTES) {
    refuse('response-body-refused');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    refuse('response-body-refused');
  }
}

/** Bound already-decoded response text to 64 KiB UTF-8 before parse. */
export function boundResponseText(text: string): string {
  if (textEncoder.encode(text).length > MAX_RESPONSE_BODY_BYTES) {
    refuse('response-body-refused');
  }
  return text;
}

function parseQuotedString(text: string, start: number): { decoded: string; end: number } {
  if (text[start] !== '"') {
    refuse('bounded-json-refused');
  }
  let position = start + 1;
  while (position < text.length) {
    const code = text[position] as string;
    if (code === '"') {
      const token = text.slice(start, position + 1);
      try {
        return { decoded: JSON.parse(token) as string, end: position + 1 };
      } catch {
        refuse('bounded-json-refused');
      }
    }
    if (code === '\\') {
      position += 2;
      if (position > text.length) {
        refuse('bounded-json-refused');
      }
      continue;
    }
    if (code < ' ') {
      refuse('bounded-json-refused');
    }
    position += 1;
  }
  refuse('bounded-json-refused');
}

function charAt(text: string, position: number): string {
  return text.charAt(position);
}

function parseNumberLexeme(text: string, start: number): { lexeme: string; end: number } {
  let position = start;
  if (charAt(text, position) === '-') {
    position += 1;
  }
  if (charAt(text, position) === '0') {
    position += 1;
  } else if (charAt(text, position) >= '1' && charAt(text, position) <= '9') {
    position += 1;
    while (position < text.length && charAt(text, position) >= '0' && charAt(text, position) <= '9') {
      position += 1;
    }
  } else {
    refuse('bounded-json-refused');
  }
  if (position < text.length && charAt(text, position) === '.') {
    position += 1;
    if (position >= text.length || charAt(text, position) < '0' || charAt(text, position) > '9') {
      refuse('bounded-json-refused');
    }
    while (position < text.length && charAt(text, position) >= '0' && charAt(text, position) <= '9') {
      position += 1;
    }
  }
  if (position < text.length && (charAt(text, position) === 'e' || charAt(text, position) === 'E')) {
    position += 1;
    if (position < text.length && (charAt(text, position) === '+' || charAt(text, position) === '-')) {
      position += 1;
    }
    if (position >= text.length || charAt(text, position) < '0' || charAt(text, position) > '9') {
      refuse('bounded-json-refused');
    }
    while (position < text.length && charAt(text, position) >= '0' && charAt(text, position) <= '9') {
      position += 1;
    }
  }
  const lexeme = text.slice(start, position);
  let parsed: unknown;
  try {
    parsed = JSON.parse(lexeme);
  } catch {
    refuse('bounded-json-refused');
  }
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) {
    refuse('bounded-json-refused');
  }
  return { lexeme, end: position };
}

type WalkerState = {
  readonly text: string;
  index: number;
  readonly valueCount: { current: number };
  readonly numericLexemes: Map<NumericLexemePath, string>;
};

function nextPath(base: string, segment: string): string {
  return base.length === 0 ? segment : `${base}.${segment}`;
}

function consumeValue(state: WalkerState, path: string, depth: number): unknown {
  if (depth > MAX_JSON_DEPTH) {
    refuse('bounded-json-refused');
  }
  state.valueCount.current += 1;
  if (state.valueCount.current > MAX_JSON_VALUES) {
    refuse('bounded-json-refused');
  }

  state.index = skipJsonWhitespace(state.text, state.index);
  const code = state.text[state.index];
  if (code === '{') {
    return consumeObject(state, path, depth);
  }
  if (code === '[') {
    return consumeArray(state, path, depth);
  }
  if (code === '"') {
    const parsed = parseQuotedString(state.text, state.index);
    state.index = parsed.end;
    return parsed.decoded;
  }
  if (code === 't' && state.text.startsWith('true', state.index)) {
    state.index += 4;
    return true;
  }
  if (code === 'f' && state.text.startsWith('false', state.index)) {
    state.index += 5;
    return false;
  }
  if (code === 'n' && state.text.startsWith('null', state.index)) {
    state.index += 4;
    return null;
  }
  if (code === '-' || (code !== undefined && code >= '0' && code <= '9')) {
    const parsed = parseNumberLexeme(state.text, state.index);
    state.numericLexemes.set(path, parsed.lexeme);
    state.index = parsed.end;
    return JSON.parse(parsed.lexeme) as unknown;
  }
  refuse('bounded-json-refused');
}

function consumeObject(state: WalkerState, path: string, depth: number): Record<string, unknown> {
  if (state.text[state.index] !== '{') {
    refuse('bounded-json-refused');
  }
  state.index += 1;
  const output: Record<string, unknown> = {};
  const seenKeys = new Set<string>();
  state.index = skipJsonWhitespace(state.text, state.index);
  if (state.text[state.index] === '}') {
    state.index += 1;
    return output;
  }
  for (;;) {
    state.index = skipJsonWhitespace(state.text, state.index);
    if (state.text[state.index] !== '"') {
      refuse('bounded-json-refused');
    }
    const keyToken = parseQuotedString(state.text, state.index);
    state.index = keyToken.end;
    if (seenKeys.has(keyToken.decoded)) {
      refuse('bounded-json-refused');
    }
    seenKeys.add(keyToken.decoded);
    state.index = skipJsonWhitespace(state.text, state.index);
    if (state.text[state.index] !== ':') {
      refuse('bounded-json-refused');
    }
    state.index += 1;
    output[keyToken.decoded] = consumeValue(
      state,
      nextPath(path, keyToken.decoded),
      depth + 1,
    );
    state.index = skipJsonWhitespace(state.text, state.index);
    if (state.text[state.index] === ',') {
      state.index += 1;
      continue;
    }
    if (state.text[state.index] === '}') {
      state.index += 1;
      return output;
    }
    refuse('bounded-json-refused');
  }
}

function consumeArray(state: WalkerState, path: string, depth: number): unknown[] {
  if (state.text[state.index] !== '[') {
    refuse('bounded-json-refused');
  }
  state.index += 1;
  const output: unknown[] = [];
  state.index = skipJsonWhitespace(state.text, state.index);
  if (state.text[state.index] === ']') {
    state.index += 1;
    return output;
  }
  let entryIndex = 0;
  for (;;) {
    output.push(consumeValue(state, nextPath(path, String(entryIndex)), depth + 1));
    entryIndex += 1;
    state.index = skipJsonWhitespace(state.text, state.index);
    if (state.text[state.index] === ',') {
      state.index += 1;
      continue;
    }
    if (state.text[state.index] === ']') {
      state.index += 1;
      return output;
    }
    refuse('bounded-json-refused');
  }
}

function deepDataEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (typeof left !== typeof right) {
    return false;
  }
  if (left === null || right === null || typeof left !== 'object') {
    return false;
  }
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!deepDataEqual(left[index], right[index])) {
        return false;
      }
    }
    return true;
  }
  if (Array.isArray(right)) {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  for (const key of leftKeys) {
    if (!Object.hasOwn(rightRecord, key)) {
      return false;
    }
    if (!deepDataEqual(leftRecord[key], rightRecord[key])) {
      return false;
    }
  }
  return true;
}

/** Duplicate-aware bounded JSON parse with exact numeric lexemes by structural path. */
export function parseBoundedJson(text: string): BoundedJsonParseResult {
  boundResponseText(text);
  let nativeValue: unknown;
  try {
    nativeValue = JSON.parse(text);
  } catch {
    refuse('bounded-json-refused');
  }

  const state: WalkerState = {
    text,
    index: 0,
    valueCount: { current: 0 },
    numericLexemes: new Map<NumericLexemePath, string>(),
  };
  const walkedValue = consumeValue(state, '', 0);
  state.index = skipJsonWhitespace(state.text, state.index);
  if (state.index !== state.text.length) {
    refuse('bounded-json-refused');
  }
  if (!deepDataEqual(nativeValue, walkedValue)) {
    refuse('bounded-json-refused');
  }

  return {
    value: walkedValue,
    numericLexemes: state.numericLexemes,
  };
}

/** Lookup a preserved numeric lexeme for a structural path such as `usage.cost`. */
export function numericLexemeAt(
  numericLexemes: ReadonlyMap<NumericLexemePath, string>,
  path: NumericLexemePath,
): string | undefined {
  return numericLexemes.get(path);
}

function countMantissaDigits(whole: string, fraction: string): number {
  return whole.length + fraction.length;
}

/**
 * Parse a nonnegative provider cost JSON number lexeme into exact ceiling microusd.
 * Zero only for an explicit zero; no float currency, coercion or guessed zero.
 */
export function parseNonnegativeCostLexeme(lexeme: string): CostMicrousdResult {
  if (lexeme.length === 0 || lexeme.length > MAX_COST_LEXEME_CHARS) {
    return { kind: 'invalid' };
  }
  if (lexeme.startsWith('-')) {
    return { kind: 'invalid' };
  }

  const match = /^(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(lexeme);
  if (match === null) {
    return { kind: 'invalid' };
  }

  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  const exponentPart = match[3];

  if (countMantissaDigits(whole, fraction) > MAX_COST_MANTISSA_DIGITS) {
    return { kind: 'invalid' };
  }

  let exponent = 0;
  if (exponentPart !== undefined) {
    if (!/^[-+]?\d+$/.test(exponentPart)) {
      return { kind: 'invalid' };
    }
    exponent = Number(exponentPart);
    if (!Number.isFinite(exponent) || Math.abs(exponent) > MAX_COST_EXPONENT) {
      return { kind: 'invalid' };
    }
  }

  const digits = BigInt(whole + fraction);
  if (digits === 0n) {
    return { kind: 'valid', costLexeme: lexeme, chargedMicrousd: 0n };
  }

  const adjustedExponent = exponent - fraction.length + MICROUSD_SCALE_EXPONENT;
  let chargedMicrousd: bigint;
  if (adjustedExponent >= 0) {
    chargedMicrousd = digits * 10n ** BigInt(adjustedExponent);
  } else {
    const divisor = 10n ** BigInt(-adjustedExponent);
    chargedMicrousd = (digits + divisor - 1n) / divisor;
  }

  if (chargedMicrousd > MAX_SQL_BIGINT) {
    return { kind: 'unrepresentable' };
  }

  return { kind: 'valid', costLexeme: lexeme, chargedMicrousd };
}
