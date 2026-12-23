const LONE_SURROGATE = /\p{Cs}/u;

/** Text of whole Unicode scalar values: no surrogate stands alone. */
export const wellFormedScalar = (value: string): boolean =>
  !LONE_SURROGATE.test(value);

/** Well-formed text without NUL. */
export const wellFormed = (value: string): boolean =>
  wellFormedScalar(value) && !value.includes('\0');
