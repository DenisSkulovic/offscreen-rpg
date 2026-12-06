import { UnsupportedGrepPatternError } from '@mastra/core/workspace';

/**
 * A grep pattern validated against the conservative subset both JavaScript
 * and PostgreSQL ARE read identically, so one source serves both engines.
 */
export interface CandidatePredicate {
  /** Bind as the right operand of `body <operator> $n`. Begins with `(?n)`. */
  source: string;
  operator: '~' | '~*';
  /** The exact matcher, built as Mastra builds it (`g` or `gi`). */
  regex: RegExp;
}

// ASCII punctuation escapes only; `\_` is excluded (alphanumeric-adjacent in ARE).
const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^{|}~`';
// PostgreSQL's repetition limit (RE_DUP_MAX).
const MAX_REPEAT = 255;

/**
 * Narrowing is applied to whole bodies and must never exclude a line the JS
 * matcher accepts. `(?n)` makes `^`/`$` match at line boundaries and keeps
 * `.`/negated classes inside one line. Residual differences only widen:
 * `$` before a kept `\r`, and `.` over `\r`. Known gap: JS (no `u` flag)
 * counts an astral character as two code units, PostgreSQL as one, so
 * patterns counting code units over astral text (`^..$` on one emoji)
 * match in JS but not in PostgreSQL. The packet's superset claim does not
 * hold for those; the owner of the provider must decide (see receipt).
 */
export function toCandidateSql(pattern: string, caseSensitive: boolean): CandidatePredicate {
  const refuse = (reason: string): never => {
    throw new UnsupportedGrepPatternError(pattern, reason);
  };
  let depth = 0;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === '\\') {
      const next = pattern[i + 1];
      if (next === undefined || !PUNCTUATION.includes(next)) refuse('escape sequence');
      i++;
    } else if (c === '[') {
      i = skipBracket(pattern, i, refuse);
    } else if (c === '(') {
      if (pattern[i + 1] === '?') refuse('group modifier or lookaround');
      depth++;
    } else if (c === ')') {
      if (--depth < 0) refuse('unbalanced parenthesis');
    } else if (c === '{') {
      const quant = /^\{(\d{1,3})(?:,(\d{0,3}))?\}/.exec(pattern.slice(i));
      if (!quant) refuse('literal brace');
      const [text = '', min = '', max = ''] = quant ?? [];
      if (Number(min) > MAX_REPEAT || Number(max) > MAX_REPEAT) refuse('repeat count');
      i += text.length - 1;
      if (pattern[i + 1] === '?') refuse('lazy quantifier');
    } else if ((c === '*' || c === '+' || c === '?') && pattern[i + 1] === '?') {
      refuse('lazy quantifier');
    } else if (c === '}') {
      refuse('literal brace');
    }
  }
  if (depth !== 0) refuse('unbalanced parenthesis');
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    return refuse(error instanceof Error ? error.message : 'invalid regular expression');
  }
  return { source: `(?n)${pattern}`, operator: caseSensitive ? '~' : '~*', regex };
}

/** Returns the index of the closing `]`; refuses anything JS and ARE disagree on. */
function skipBracket(
  pattern: string,
  open: number,
  refuse: (reason: string) => never,
): number {
  let i = open + 1;
  if (pattern[i] === '^') i++;
  if (pattern[i] === ']') refuse('empty or leading-] bracket expression');
  for (; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === ']') return i;
    if (c === '\\') refuse('escape inside bracket expression');
    if (c === '[') refuse('nested bracket or character class');
  }
  return refuse('unterminated bracket expression');
}
