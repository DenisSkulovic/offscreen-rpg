import type {
  UsageErrorCode,
  KnownFacts,
  KnownUsage,
  ObservationEvidence,
  PartialFacts,
  ProviderObservation,
  Result,
  StoredResult,
  TrustedAuthority,
} from '../contracts.js';
import { validateOpaqueGenerationId } from './generation-claims.js';
import {
  assertJsonEncodable,
  canonicalJsonString,
  canonicalJsonUtf8,
  MAX_FACT_OR_RESULT_JSON_BYTES,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from '../encoding.js';

const KNOWN_USAGE_KEYS = [
  'inputTokens',
  'generatedTokens',
  'totalTokens',
  'reasoningTokens',
  'cachedRead',
  'cachedWrite',
  'costLexeme',
  'chargedMicrousd',
  'calculatedMicrousd',
] as const satisfies ReadonlyArray<keyof KnownUsage>;

const STORED_RESULT_KEYS = [
  'phase',
  'content',
  'finishReason',
  'usage',
] as const satisfies ReadonlyArray<keyof StoredResult>;

const TEXT_CONTENT_KEYS = ['type', 'text'] as const;
const TOOL_CONTENT_KEYS = ['type', 'toolCallId', 'toolName', 'input'] as const;

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isPlainDataObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyOwnDataKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      return false;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      return false;
    }
  }
  return true;
}

function hasUnpairedSurrogates(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) {
        return true;
      }
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function hasOnlyValidUnicodeScalars(value: string): boolean {
  if (hasUnpairedSurrogates(value)) {
    return false;
  }
  for (let index = 0; index < value.length; ) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      index += 2;
      continue;
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      return false;
    }
    index += 1;
  }
  return true;
}

function hasForbiddenToolCallControl(value: string): boolean {
  for (let index = 0; index < value.length; ) {
    const code = value.charCodeAt(index);
    let codePoint = code;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      codePoint = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      index += 2;
    } else {
      index += 1;
    }
    if (
      (codePoint >= 0x0 && codePoint <= 0x1f) ||
      codePoint === 0x7f ||
      (codePoint >= 0x80 && codePoint <= 0x9f)
    ) {
      return true;
    }
  }
  return false;
}

export function isToolCallId(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (!hasOnlyValidUnicodeScalars(value)) {
    return false;
  }
  if (hasForbiddenToolCallControl(value)) {
    return false;
  }
  return utf8ByteLength(value) <= 128;
}

export function validateReadArguments(value: unknown): boolean {
  if (!isPlainDataObject(value)) {
    return false;
  }
  if (!hasOnlyOwnDataKeys(value, ['id'])) {
    return false;
  }
  const id = value.id;
  if (typeof id !== 'string' || id.length === 0) {
    return false;
  }
  if (!/\S/.test(id)) {
    return false;
  }
  if (!hasOnlyValidUnicodeScalars(id)) {
    return false;
  }
  if (utf8ByteLength(id) > 256) {
    return false;
  }
  try {
    if (utf8ByteLength(canonicalJsonString(value)) > 1024) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

export function isSafeNonNegativeInteger(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 9_007_199_254_740_991
  );
}

export function validateKnownUsage(usage: KnownUsage): boolean {
  if (
    !isSafeNonNegativeInteger(usage.inputTokens) ||
    !isSafeNonNegativeInteger(usage.generatedTokens) ||
    !isSafeNonNegativeInteger(usage.totalTokens)
  ) {
    return false;
  }
  const tokenSum = usage.inputTokens + usage.generatedTokens;
  if (!Number.isSafeInteger(tokenSum)) {
    return false;
  }
  if (tokenSum !== usage.totalTokens) {
    return false;
  }
  if (usage.reasoningTokens !== null) {
    if (!isSafeNonNegativeInteger(usage.reasoningTokens)) {
      return false;
    }
    if (usage.reasoningTokens > usage.generatedTokens) {
      return false;
    }
  }
  if (usage.cachedRead !== null) {
    if (!isSafeNonNegativeInteger(usage.cachedRead)) {
      return false;
    }
    if (usage.cachedRead > usage.inputTokens) {
      return false;
    }
  }
  if (usage.cachedWrite !== null) {
    if (!isSafeNonNegativeInteger(usage.cachedWrite)) {
      return false;
    }
    if (usage.cachedWrite > usage.inputTokens) {
      return false;
    }
  }
  if (usage.cachedRead !== null && usage.cachedWrite !== null) {
    const cacheSum = usage.cachedRead + usage.cachedWrite;
    if (!Number.isSafeInteger(cacheSum)) {
      return false;
    }
    if (cacheSum > usage.inputTokens) {
      return false;
    }
  }
  try {
    parseCanonicalUnsignedDecimal(usage.chargedMicrousd);
  } catch {
    return false;
  }
  if (usage.calculatedMicrousd !== null) {
    try {
      parseCanonicalUnsignedDecimal(usage.calculatedMicrousd);
    } catch {
      return false;
    }
  }
  return typeof usage.costLexeme === 'string' && usage.costLexeme.length > 0;
}

export function usageMatches(left: KnownUsage, right: KnownUsage): boolean {
  return (
    left.inputTokens === right.inputTokens &&
    left.generatedTokens === right.generatedTokens &&
    left.totalTokens === right.totalTokens &&
    left.reasoningTokens === right.reasoningTokens &&
    left.cachedRead === right.cachedRead &&
    left.cachedWrite === right.cachedWrite &&
    left.costLexeme === right.costLexeme &&
    left.chargedMicrousd === right.chargedMicrousd &&
    left.calculatedMicrousd === right.calculatedMicrousd
  );
}

export function partialFromKnownFacts(facts: KnownFacts): PartialFacts {
  return Object.freeze({
    issuer: facts.issuer,
    externalGenerationId: facts.externalGenerationId,
    reportedModel: facts.reportedModel,
    reportedProvider: facts.reportedProvider,
    inputTokens: facts.inputTokens,
    generatedTokens: facts.generatedTokens,
    totalTokens: facts.totalTokens,
    reasoningTokens: facts.reasoningTokens,
    cachedRead: facts.cachedRead,
    cachedWrite: facts.cachedWrite,
    costLexeme: facts.costLexeme,
    chargedMicrousd: facts.chargedMicrousd,
    calculatedMicrousd: facts.calculatedMicrousd,
  });
}

export function partialFromObservation(observation: ProviderObservation): PartialFacts {
  if (observation.kind === 'unknown') {
    return observation.partial;
  }
  return partialFromKnownFacts(observation.facts);
}

export function computeObservationDigest(
  observation: ProviderObservation,
  evidence: Omit<ObservationEvidence, 'observationDigest'>,
): string {
  return sha256CanonicalJson({
    observation,
    attemptId: evidence.attemptId,
    wireHash: evidence.wireHash,
    transport: evidence.transport,
  });
}

export function factsDigestForObservation(observation: ProviderObservation): string {
  const partial = partialFromObservation(observation);
  if (observation.kind === 'unknown') {
    return sha256CanonicalJson(partial);
  }
  return sha256CanonicalJson(partialFromKnownFacts(observation.facts));
}

function validateToolArgumentsInput(input: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return false;
  }
  if (!validateReadArguments(parsed)) {
    return false;
  }
  try {
    return input === canonicalJsonString(parsed);
  } catch {
    return false;
  }
}

function validateTerminalTextContent(text: string): boolean {
  if (utf8ByteLength(text) > 8192) {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isPlainDataObject(parsed)) {
    return false;
  }
  if (!hasOnlyOwnDataKeys(parsed, ['answer'])) {
    return false;
  }
  if (typeof parsed.answer !== 'string') {
    return false;
  }
  try {
    return text === canonicalJsonString(parsed);
  } catch {
    return false;
  }
}

export function validateDeliveredResult(
  result: StoredResult,
  attemptPhase: 'tool' | 'terminal',
  facts: KnownFacts,
): boolean {
  if (result.phase !== attemptPhase) {
    return false;
  }
  if (!isPlainDataObject(result as unknown as Record<string, unknown>)) {
    return false;
  }
  if (!hasOnlyOwnDataKeys(result as unknown as Record<string, unknown>, STORED_RESULT_KEYS)) {
    return false;
  }
  if (!validateKnownUsage(result.usage)) {
    return false;
  }
  if (!isPlainDataObject(result.usage as unknown as Record<string, unknown>)) {
    return false;
  }
  if (
    !hasOnlyOwnDataKeys(
      result.usage as unknown as Record<string, unknown>,
      KNOWN_USAGE_KEYS,
    )
  ) {
    return false;
  }
  if (!usageMatches(result.usage, facts)) {
    return false;
  }
  try {
    assertJsonEncodable(result);
    const bytes = canonicalJsonUtf8(result);
    if (bytes.length === 0 || bytes.length > MAX_FACT_OR_RESULT_JSON_BYTES) {
      return false;
    }
  } catch {
    return false;
  }
  if (result.content.length !== 1) {
    return false;
  }
  const item = result.content[0] as Record<string, unknown>;
  if (!isPlainDataObject(item)) {
    return false;
  }
  if (attemptPhase === 'tool') {
    if (result.finishReason !== 'tool-calls') {
      return false;
    }
    if (!hasOnlyOwnDataKeys(item, TOOL_CONTENT_KEYS)) {
      return false;
    }
    if (item.type !== 'tool-call' || item.toolName !== 'read_source') {
      return false;
    }
    if (!isToolCallId(item.toolCallId)) {
      return false;
    }
    if (typeof item.input !== 'string' || !validateToolArgumentsInput(item.input)) {
      return false;
    }
    return true;
  }
  if (result.finishReason !== 'stop') {
    return false;
  }
  if (!hasOnlyOwnDataKeys(item, TEXT_CONTENT_KEYS)) {
    return false;
  }
  if (item.type !== 'text' || typeof item.text !== 'string') {
    return false;
  }
  return validateTerminalTextContent(item.text);
}

const PARTIAL_FIELD_KEYS = [
  'issuer',
  'externalGenerationId',
  'reportedModel',
  'reportedProvider',
  'inputTokens',
  'generatedTokens',
  'totalTokens',
  'reasoningTokens',
  'cachedRead',
  'cachedWrite',
  'costLexeme',
  'chargedMicrousd',
  'calculatedMicrousd',
] as const satisfies ReadonlyArray<keyof PartialFacts>;

const KNOWN_FACTS_KEYS = [
  'issuer',
  'externalGenerationId',
  'reportedModel',
  'reportedProvider',
  ...KNOWN_USAGE_KEYS,
] as const satisfies ReadonlyArray<keyof KnownFacts>;

const UNKNOWN_OBSERVATION_KEYS = [
  'kind',
  'issuer',
  'externalGenerationId',
  'partial',
  'code',
] as const;

const KNOWN_INVALID_OBSERVATION_KEYS = ['kind', 'facts', 'code'] as const;
const KNOWN_VALID_OBSERVATION_KEYS = ['kind', 'facts', 'result'] as const;

function observationIssuer(observation: ProviderObservation): string {
  return observation.kind === 'unknown'
    ? observation.issuer
    : observation.facts.issuer;
}

type MutablePartialFacts = {
  -readonly [Key in keyof PartialFacts]: PartialFacts[Key];
};

function parsePartialFactsShape(value: unknown): PartialFacts | null {
  if (!isPlainDataObject(value)) {
    return null;
  }
  const object = value as Record<string, unknown>;
  if (!hasOnlyOwnDataKeys(object, PARTIAL_FIELD_KEYS as unknown as string[])) {
    return null;
  }
  const output: MutablePartialFacts = {
    issuer: null,
    externalGenerationId: null,
    reportedModel: null,
    reportedProvider: null,
    inputTokens: null,
    generatedTokens: null,
    totalTokens: null,
    reasoningTokens: null,
    cachedRead: null,
    cachedWrite: null,
    costLexeme: null,
    chargedMicrousd: null,
    calculatedMicrousd: null,
  };
  for (const key of PARTIAL_FIELD_KEYS) {
    const field = object[key];
    if (
      key === 'issuer' ||
      key === 'externalGenerationId' ||
      key === 'reportedModel' ||
      key === 'reportedProvider' ||
      key === 'costLexeme' ||
      key === 'chargedMicrousd' ||
      key === 'calculatedMicrousd'
    ) {
      if (field !== null && typeof field !== 'string') {
        return null;
      }
      output[key] = field as string | null;
      continue;
    }
    if (field !== null && !isSafeNonNegativeInteger(field as number)) {
      return null;
    }
    output[key] = field as number | null;
  }
  return Object.freeze({ ...output });
}

function presentTokenInvalid(value: number | null): boolean {
  return value !== null && !isSafeNonNegativeInteger(value);
}

function discardTokenGroup(mutable: MutablePartialFacts): void {
  mutable.inputTokens = null;
  mutable.generatedTokens = null;
  mutable.totalTokens = null;
}

function detachMeteringGroups(partial: PartialFacts): PartialFacts {
  const mutable: MutablePartialFacts = { ...partial };

  const inputTokens = mutable.inputTokens;
  const generatedTokens = mutable.generatedTokens;
  const totalTokens = mutable.totalTokens;

  if (
    presentTokenInvalid(inputTokens) ||
    presentTokenInvalid(generatedTokens) ||
    presentTokenInvalid(totalTokens)
  ) {
    discardTokenGroup(mutable);
  } else if (
    inputTokens !== null &&
    generatedTokens !== null &&
    totalTokens !== null
  ) {
    const sum = inputTokens + generatedTokens;
    if (!Number.isSafeInteger(sum) || sum !== totalTokens) {
      discardTokenGroup(mutable);
    }
  }

  const tokenGroupComplete =
    mutable.inputTokens !== null &&
    mutable.generatedTokens !== null &&
    mutable.totalTokens !== null;

  if (!tokenGroupComplete) {
    mutable.reasoningTokens = null;
    mutable.cachedRead = null;
    mutable.cachedWrite = null;
  } else {
    const input = mutable.inputTokens as number;
    const generated = mutable.generatedTokens as number;
    if (
      mutable.reasoningTokens !== null &&
      (!isSafeNonNegativeInteger(mutable.reasoningTokens) ||
        mutable.reasoningTokens > generated)
    ) {
      mutable.reasoningTokens = null;
    }
    if (
      mutable.cachedRead !== null &&
      (!isSafeNonNegativeInteger(mutable.cachedRead) ||
        mutable.cachedRead > input)
    ) {
      mutable.cachedRead = null;
    }
    if (
      mutable.cachedWrite !== null &&
      (!isSafeNonNegativeInteger(mutable.cachedWrite) ||
        mutable.cachedWrite > input)
    ) {
      mutable.cachedWrite = null;
    }
    if (mutable.cachedRead !== null && mutable.cachedWrite !== null) {
      const cacheSum = mutable.cachedRead + mutable.cachedWrite;
      if (!Number.isSafeInteger(cacheSum) || cacheSum > input) {
        mutable.cachedRead = null;
        mutable.cachedWrite = null;
      }
    }
  }

  let discardCostGroup = false;
  const costLexeme = mutable.costLexeme;
  const chargedMicrousd = mutable.chargedMicrousd;
  const calculatedMicrousd = mutable.calculatedMicrousd;

  if (costLexeme !== null) {
    if (typeof costLexeme !== 'string' || costLexeme.length === 0) {
      discardCostGroup = true;
    }
  }
  if (chargedMicrousd !== null) {
    if (typeof chargedMicrousd !== 'string') {
      discardCostGroup = true;
    } else {
      try {
        parseCanonicalUnsignedDecimal(chargedMicrousd);
      } catch {
        discardCostGroup = true;
      }
    }
  }
  if (calculatedMicrousd !== null) {
    if (typeof calculatedMicrousd !== 'string') {
      discardCostGroup = true;
    } else {
      try {
        parseCanonicalUnsignedDecimal(calculatedMicrousd);
      } catch {
        discardCostGroup = true;
      }
    }
  }
  if (discardCostGroup) {
    mutable.costLexeme = null;
    mutable.chargedMicrousd = null;
    mutable.calculatedMicrousd = null;
  }

  return Object.freeze({ ...mutable });
}

function meteringGroupsComplete(partial: PartialFacts): boolean {
  return (
    partial.inputTokens !== null &&
    partial.generatedTokens !== null &&
    partial.totalTokens !== null &&
    partial.costLexeme !== null &&
    partial.chargedMicrousd !== null
  );
}

function validateObservationExactShape(
  observation: ProviderObservation,
): boolean {
  if (!isPlainDataObject(observation as unknown as Record<string, unknown>)) {
    return false;
  }
  const row = observation as unknown as Record<string, unknown>;
  if (observation.kind === 'unknown') {
    if (!hasOnlyOwnDataKeys(row, UNKNOWN_OBSERVATION_KEYS)) {
      return false;
    }
    if (typeof row.issuer !== 'string' || typeof row.code !== 'string') {
      return false;
    }
  if (row.externalGenerationId !== null && typeof row.externalGenerationId !== 'string') {
      return false;
    }
    return parsePartialFactsShape(row.partial) !== null;
  }
  if (observation.kind === 'known-invalid') {
    if (!hasOnlyOwnDataKeys(row, KNOWN_INVALID_OBSERVATION_KEYS)) {
      return false;
    }
    if (typeof row.code !== 'string') {
      return false;
    }
  } else if (observation.kind === 'known-valid') {
    if (!hasOnlyOwnDataKeys(row, KNOWN_VALID_OBSERVATION_KEYS)) {
      return false;
    }
  }
  const facts = row.facts;
  if (!isPlainDataObject(facts)) {
    return false;
  }
  if (!hasOnlyOwnDataKeys(facts, KNOWN_FACTS_KEYS as unknown as string[])) {
    return false;
  }
  if (!validateKnownUsage(facts as unknown as KnownUsage)) {
    return false;
  }
  for (const key of [
    'issuer',
    'externalGenerationId',
    'reportedModel',
    'reportedProvider',
  ] as const) {
    if (typeof facts[key] !== 'string' || (facts[key] as string).length === 0) {
      return false;
    }
  }
  if (observation.kind === 'known-valid') {
    const result = row.result;
    if (!isPlainDataObject(result)) {
      return false;
    }
    return hasOnlyOwnDataKeys(
      result,
      STORED_RESULT_KEYS as unknown as string[],
    );
  }
  return true;
}

export function parseStoredPartialFactsStrict(value: unknown): PartialFacts | null {
  if (value === null || value === undefined) {
    return null;
  }
  return parsePartialFactsShape(value);
}

export type DetachedSettlementObservation =
  | Readonly<{ kind: 'refused'; code: UsageErrorCode }>
  | Readonly<{
      kind: 'ok';
      observation: ProviderObservation;
      partial: PartialFacts;
      claim: Readonly<{ issuer: string; externalGenerationId: string }> | null;
      chargeable: boolean;
    }>;

export function validateAndDetachObservationForSettlement(
  observation: ProviderObservation,
  authority: TrustedAuthority,
): DetachedSettlementObservation {
  if (!validateObservationExactShape(observation)) {
    return { kind: 'refused', code: 'invalid-receipt' };
  }

  const registeredIssuer = authority.route.issuer;
  const wireIssuer = observationIssuer(observation);
  if (wireIssuer !== registeredIssuer) {
    return { kind: 'refused', code: 'invalid-receipt' };
  }

  let rawPartial: PartialFacts;
  if (observation.kind === 'unknown') {
    const parsed = parsePartialFactsShape(observation.partial);
    if (parsed === null) {
      return { kind: 'refused', code: 'invalid-receipt' };
    }
    rawPartial = parsed;
  } else {
    rawPartial = partialFromKnownFacts(observation.facts);
  }

  const detached = detachMeteringGroups(rawPartial);
  const detachedWithIdentity = Object.freeze({
    ...detached,
    issuer: wireIssuer,
    externalGenerationId:
      observation.kind === 'unknown'
        ? observation.externalGenerationId
        : observation.facts.externalGenerationId,
  });

  let normalized: ProviderObservation;
  if (observation.kind === 'unknown') {
    normalized = Object.freeze({
      kind: 'unknown',
      issuer: wireIssuer,
      externalGenerationId: observation.externalGenerationId,
      partial: detachedWithIdentity,
      code: observation.code,
    });
  } else if (observation.kind === 'known-invalid') {
    normalized = observation;
  } else {
    normalized = Object.freeze({
      kind: 'known-valid',
      facts: observation.facts,
      result: observation.result,
    });
  }

  const chargeable =
    (observation.kind === 'known-valid' || observation.kind === 'known-invalid') &&
    meteringGroupsComplete(detachedWithIdentity);

  const claimId =
    observation.kind === 'unknown'
      ? observation.externalGenerationId
      : observation.facts.externalGenerationId;

  let claimPair: Readonly<{
    issuer: string;
    externalGenerationId: string;
  }> | null = null;
  if (claimId !== null && validateOpaqueGenerationId(claimId)) {
    if (
      detachedWithIdentity.externalGenerationId !== null &&
      detachedWithIdentity.externalGenerationId === claimId
    ) {
      claimPair = {
        issuer: wireIssuer,
        externalGenerationId: claimId,
      };
    }
  }

  return {
    kind: 'ok',
    observation: normalized,
    partial: detachedWithIdentity,
    claim: claimPair,
    chargeable,
  };
}