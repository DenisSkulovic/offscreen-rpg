const LONE_SURROGATE = /\p{Cs}/u;

/** Text of whole Unicode scalar values (no surrogate stands alone), without NUL. */
export const wellFormed = (value: string): boolean =>
  !LONE_SURROGATE.test(value) && !value.includes('\0');
