const textEncoder = new TextEncoder();

export const EXPECTED_MODEL = 'openai/gpt-4o-mini';
export const EXPECTED_PROVIDER = 'OpenAI';
export const MAX_GENERATION_ID_UTF8_BYTES = 256;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

export function hasForbiddenGenerationControl(value: string): boolean {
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

export function isValidGenerationId(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (hasForbiddenGenerationControl(value)) {
    return false;
  }
  return utf8ByteLength(value) <= MAX_GENERATION_ID_UTF8_BYTES;
}

export function resolveExternalGenerationId(
  bodyId: unknown,
  observedGenerationHeader: string | null,
): { id: string | null; conflict: boolean } {
  const headerValid =
    observedGenerationHeader !== null &&
    isValidGenerationId(observedGenerationHeader)
      ? observedGenerationHeader
      : null;
  const bodyValid = isValidGenerationId(bodyId) ? bodyId : null;

  if (headerValid !== null && bodyValid !== null && headerValid !== bodyValid) {
    return { id: null, conflict: true };
  }
  if (headerValid !== null) {
    return { id: headerValid, conflict: false };
  }
  if (bodyValid !== null) {
    return { id: bodyValid, conflict: false };
  }
  return { id: null, conflict: false };
}

export function routeMatches(reportedModel: string, reportedProvider: string): boolean {
  return reportedModel === EXPECTED_MODEL && reportedProvider === EXPECTED_PROVIDER;
}