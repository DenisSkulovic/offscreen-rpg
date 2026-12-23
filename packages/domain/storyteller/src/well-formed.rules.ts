const LONE_SURROGATE = /\p{Cs}/u;

/** Stored text: no lone surrogates (not UTF-8 encodable) and no NUL (refused by PostgreSQL). */
export const wellFormed = (value: string) =>
  !LONE_SURROGATE.test(value) && !value.includes('\0');
