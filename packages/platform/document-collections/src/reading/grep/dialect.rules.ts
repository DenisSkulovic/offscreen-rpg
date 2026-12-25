import { UnsupportedGrepPatternError } from '@mastra/core/workspace';

/**
 * A grep pattern validated against the conservative subset both JavaScript
 * and PostgreSQL ARE read identically, so one source serves both engines.
 */
export interface CandidatePredicate {
  /** Bind as the right operand of `body <operator> $n`. Begins with `(?n)`. */
  readonly source: string;
  readonly operator: '~' | '~*';
  /** The exact matcher, built as Mastra builds it (`g` or `gi`). */
  readonly regex: RegExp;
}

/** Per open group, from the outside in: does its body hold an unbounded quantifier or an alternation? */
type OpenGroups = boolean[];

/** Reads the token at `at`, records its risk and returns the index of its last character. */
type TokenRule = (pattern: string, at: number, groups: OpenGroups) => number;

// ASCII punctuation escapes only; `\_` is excluded (alphanumeric-adjacent in ARE).
const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^{|}~`';

// PostgreSQL's repetition limit (RE_DUP_MAX).
const MAX_REPEAT = 255;

const TOKEN_RULES: Readonly<Record<string, TokenRule>> = {
  '\\': escapeToken,
  '[': skipBracket,
  '(': openGroup,
  ')': closeGroup,
  '|': alternation,
  '{': braceQuantifier,
  '*': quantifier,
  '+': quantifier,
  '?': quantifier,
  '}': (pattern) => refuse(pattern, 'literal brace'),
};

/**
 * Narrowing is applied to whole bodies and must never exclude a line the JS
 * matcher accepts. `(?n)` makes `^`/`$` match at line boundaries and keeps
 * `.`/negated classes inside one line. Residual differences only widen:
 * `$` before a kept `\r`, and `.` over `\r`. The translation alone is not a superset
 * over astral text: JS (no `u` flag) counts an astral character as two code units,
 * PostgreSQL as one, so `^..$` matches one emoji in JS only. `isPgNarrowable` therefore
 * refuses narrowing for those patterns and for non-ASCII case folding.
 *
 * Shrink of the dialect (nothing is widened): JavaScript runs the exact matcher over
 * bodies up to 8 MiB with a backtracking engine, so a group that is itself repeated more
 * than once AND whose body holds `*`, `+`, `{m,}` or `|` (`(a+)+b`, `(a*)*`, `(a|aa)+`)
 * is refused: those are the classic exponential shapes. This is a reduction, not a proof:
 * accepted patterns such as `a*a*a*b` can still take polynomial time in a synchronous
 * `RegExp.exec`, which no SQL timeout or scan-byte bound interrupts. A NUL in the pattern is
 * refused too, since PostgreSQL cannot bind it.
 */
export function toCandidateSql(
  pattern: string,
  caseSensitive: boolean,
): CandidatePredicate {
  checkPattern(pattern);
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    return refuse(
      pattern,
      error instanceof Error ? error.message : 'invalid regular expression',
    );
  }
  return {
    source: `(?n)${pattern}`,
    operator: caseSensitive ? '~' : '~*',
    regex,
  };
}

/**
 * Whether the PostgreSQL regex may be used as a candidate filter. It must never be
 * NARROWER than the JavaScript matcher, and two engine differences can make it so:
 * - PostgreSQL counts an astral character as one character, JavaScript without the `u`
 *   flag as two code units, so a pattern containing an unescaped `.`, a negated bracket
 *   (`[^`) or an astral character can match in JS where PostgreSQL does not;
 * - case-insensitive matching folds non-ASCII letters differently (`~*` vs `/i`).
 * In those cases every scope member is a candidate (still bounded by the scan limits).
 * Brackets are skipped as units: `.` inside `[...]` is a literal in both engines.
 */
export function isPgNarrowable(
  pattern: string,
  caseSensitive: boolean,
): boolean {
  if (
    !caseSensitive &&
    Array.from(pattern).some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f)
  ) {
    return false;
  }
  // Without the `u` flag JavaScript sees an astral character as two code units (a bracket
  // `[🚀a]{2}` or `🚀{2}` matches one emoji there), PostgreSQL as one character.
  if (/[\ud800-\udfff]/.test(pattern)) {
    return false;
  }
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      i++;
    } else if (c === '.') {
      return false;
    } else if (c === '[') {
      if (pattern[i + 1] === '^') {
        return false;
      }
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        return false;
      }
      i = close;
    }
  }
  return true;
}

/** Refuses a pattern outside the dialect both engines read identically. */
function checkPattern(pattern: string): void {
  if (pattern.includes('\0')) {
    refuse(pattern, 'NUL character');
  }
  const groups: OpenGroups = [];
  for (let at = 0; at < pattern.length; at++) {
    const rule = TOKEN_RULES[pattern.charAt(at)];
    if (rule !== undefined) {
      at = rule(pattern, at, groups);
    }
  }
  if (groups.length > 0) {
    refuse(pattern, 'unbalanced parenthesis');
  }
}

function escapeToken(pattern: string, at: number): number {
  const next = pattern[at + 1];
  if (next === undefined || !PUNCTUATION.includes(next)) {
    refuse(pattern, 'escape sequence');
  }
  return at + 1;
}

function openGroup(pattern: string, at: number, groups: OpenGroups): number {
  if (pattern[at + 1] === '?') {
    refuse(pattern, 'group modifier or lookaround');
  }
  groups.push(false);
  return at;
}

function closeGroup(pattern: string, at: number, groups: OpenGroups): number {
  const bodyRisky = groups.pop();
  if (bodyRisky === undefined) {
    refuse(pattern, 'unbalanced parenthesis');
  }
  if (bodyRisky) {
    if (isRepeatedMoreThanOnce(pattern.slice(at + 1))) {
      refuse(
        pattern,
        'nested quantifiers (quantified group containing *, +, {m,} or |)',
      );
    }
    markRisky(groups);
  }
  return at;
}

function alternation(_pattern: string, at: number, groups: OpenGroups): number {
  markRisky(groups);
  return at;
}

function braceQuantifier(
  pattern: string,
  at: number,
  groups: OpenGroups,
): number {
  const quant = /^\{(\d{1,3})(?:,(\d{0,3}))?\}/.exec(pattern.slice(at));
  if (!quant) {
    return refuse(pattern, 'literal brace');
  }
  const [text, min = '', max = ''] = quant;
  if (Number(min) > MAX_REPEAT || Number(max) > MAX_REPEAT) {
    refuse(pattern, 'repeat count');
  }
  const end = at + text.length - 1;
  if (pattern[end + 1] === '?') {
    refuse(pattern, 'lazy quantifier');
  }
  if (text.includes(',') && max === '') {
    markRisky(groups);
  }
  return end;
}

function quantifier(pattern: string, at: number, groups: OpenGroups): number {
  if (pattern[at + 1] === '?') {
    refuse(pattern, 'lazy quantifier');
  }
  if (pattern[at] !== '?') {
    markRisky(groups);
  }
  return at;
}

function refuse(pattern: string, reason: string): never {
  throw new UnsupportedGrepPatternError(pattern, reason);
}

function markRisky(groups: OpenGroups): void {
  if (groups.length > 0) {
    groups[groups.length - 1] = true;
  }
}

/**
 * Whether the quantifier at the start of `rest` (just after a `)`) repeats the group more
 * than once: `*`, `+`, `{m,}` or `{m,n}` with n > 1. `?`, `{0,1}` and `{1}` do not.
 */
function isRepeatedMoreThanOnce(rest: string): boolean {
  const first = rest[0];
  if (first === '*' || first === '+') {
    return true;
  }
  const quant = /^\{(\d{1,3})(?:(,)(\d{0,3}))?\}/.exec(rest);
  if (!quant) {
    return false;
  }
  const [, min = '', comma, max = ''] = quant;
  return comma === undefined ? Number(min) > 1 : max === '' || Number(max) > 1;
}

/** Returns the index of the closing `]`; refuses anything JS and ARE disagree on. */
function skipBracket(pattern: string, open: number): number {
  let i = open + 1;
  if (pattern[i] === '^') {
    i++;
  }
  if (pattern[i] === ']') {
    refuse(pattern, 'empty or leading-] bracket expression');
  }
  for (; i < pattern.length; i++) {
    const c = pattern.charAt(i);
    if (c === ']') {
      return i;
    }
    if (c === '\\') {
      refuse(pattern, 'escape inside bracket expression');
    }
    if (c === '[') {
      refuse(pattern, 'nested bracket or character class');
    }
  }
  return refuse(pattern, 'unterminated bracket expression');
}
