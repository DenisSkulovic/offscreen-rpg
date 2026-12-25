export type RangeSlice =
  | { readonly kind: 'ok'; readonly text: string }
  | { readonly kind: 'invalid_range' };

export type TextWindow =
  | {
      readonly kind: 'ok';
      readonly text: string;
      readonly start: number;
      readonly end: number;
      /** Present exactly when text remains after `end`. */
      readonly nextStart?: number;
    }
  | { readonly kind: 'invalid_range' };

/** The most UTF-16 units one body response carries (at most 96 KiB of UTF-8). */
export const MAX_WINDOW_UNITS = 32 * 1024;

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
  if (!valid) {
    return { kind: 'invalid_range' };
  }
  if (splitsPair(text, start) || splitsPair(text, end)) {
    return { kind: 'invalid_range' };
  }
  return { kind: 'ok', text: text.slice(start, end) };
}

/**
 * One bounded range of a body. An explicit `end` is exact or refused, never clipped; an
 * absent one stops at the bound, on a scalar boundary.
 */
export function windowUtf16(text: string, start = 0, end?: number): TextWindow {
  let stop = end ?? Math.min(text.length, start + MAX_WINDOW_UNITS);
  if (end === undefined && splitsPair(text, stop)) {
    stop -= 1;
  }
  if (stop - start > MAX_WINDOW_UNITS) {
    return { kind: 'invalid_range' };
  }
  const slice = sliceUtf16(text, start, stop);
  if (slice.kind !== 'ok') {
    return slice;
  }
  return {
    kind: 'ok',
    text: slice.text,
    start,
    end: stop,
    ...(stop < text.length ? { nextStart: stop } : {}),
  };
}

function splitsPair(text: string, boundary: number): boolean {
  if (boundary <= 0 || boundary >= text.length) {
    return false;
  }
  return (
    isHighSurrogate(text.charCodeAt(boundary - 1)) &&
    isLowSurrogate(text.charCodeAt(boundary))
  );
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd8_00 && unit <= 0xdb_ff;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc_00 && unit <= 0xdf_ff;
}
