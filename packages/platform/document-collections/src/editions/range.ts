export type RangeSlice =
  | { readonly kind: 'ok'; readonly text: string }
  | { readonly kind: 'invalid-range' };

const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;
const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;

/**
 * Slices `[start, end)` in UTF-16 code units (the unit of JavaScript string indexes and
 * of the provider's ranges). A boundary inside a surrogate pair would yield an ill-formed
 * string, so it is refused rather than adjusted.
 */
export function sliceUtf16(
  text: string,
  start: number,
  end: number = text.length,
): RangeSlice {
  const valid =
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    start <= end &&
    end <= text.length;
  if (!valid) return { kind: 'invalid-range' };
  if (splitsPair(text, start) || splitsPair(text, end))
    return { kind: 'invalid-range' };
  return { kind: 'ok', text: text.slice(start, end) };
}

function splitsPair(text: string, boundary: number): boolean {
  if (boundary <= 0 || boundary >= text.length) return false;
  return (
    isHighSurrogate(text.charCodeAt(boundary - 1)) &&
    isLowSurrogate(text.charCodeAt(boundary))
  );
}
