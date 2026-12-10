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
  const refuse = (reason: string): never => {
    throw new UnsupportedGrepPatternError(pattern, reason);
  };
  if (pattern.includes('\0')) {
    refuse('NUL character');
  }
  // Per open group: does its body hold an unbounded quantifier or an alternation?
  const risky: boolean[] = [];
  const markRisky = (): void => {
    if (risky.length > 0) {
      risky[risky.length - 1] = true;
    }
  };
  let depth = 0;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === '\\') {
      const next = pattern[i + 1];
      if (next === undefined || !PUNCTUATION.includes(next)) {
        refuse('escape sequence');
      }
      i++;
    } else if (c === '[') {
      i = skipBracket(pattern, i, refuse);
    } else if (c === '(') {
      if (pattern[i + 1] === '?') {
        refuse('group modifier or lookaround');
      }
      depth++;
      risky.push(false);
    } else if (c === ')') {
      if (--depth < 0) {
        refuse('unbalanced parenthesis');
      }
      const bodyRisky = risky.pop() === true;
      if (bodyRisky) {
        if (isRepeatedMoreThanOnce(pattern.slice(i + 1))) {
          refuse(
            'nested quantifiers (quantified group containing *, +, {m,} or |)',
          );
        }
        markRisky();
      }
    } else if (c === '|') {
      markRisky();
    } else if (c === '{') {
      const quant = /^\{(\d{1,3})(?:,(\d{0,3}))?\}/.exec(pattern.slice(i));
      if (!quant) {
        refuse('literal brace');
      }
      const [text = '', min = '', max = ''] = quant ?? [];
      if (Number(min) > MAX_REPEAT || Number(max) > MAX_REPEAT) {
        refuse('repeat count');
      }
      i += text.length - 1;
      if (pattern[i + 1] === '?') {
        refuse('lazy quantifier');
      }
      if (text.includes(',') && max === '') {
        markRisky();
      }
    } else if (c === '*' || c === '+' || c === '?') {
      if (pattern[i + 1] === '?') {
        refuse('lazy quantifier');
      }
      if (c !== '?') {
        markRisky();
      }
    } else if (c === '}') {
      refuse('literal brace');
    }
  }
  if (depth !== 0) {
    refuse('unbalanced parenthesis');
  }
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    return refuse(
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
function skipBracket(
  pattern: string,
  open: number,
  refuse: (reason: string) => never,
): number {
  let i = open + 1;
  if (pattern[i] === '^') {
    i++;
  }
  if (pattern[i] === ']') {
    refuse('empty or leading-] bracket expression');
  }
  for (; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === ']') {
      return i;
    }
    if (c === '\\') {
      refuse('escape inside bracket expression');
    }
    if (c === '[') {
      refuse('nested bracket or character class');
    }
  }
  return refuse('unterminated bracket expression');
}

/**
 * Whether the PostgreSQL regex may be used as a candidate filter. It must never be
 * NARROWER than the JavaScript matcher, and two engine differences can make it so:
 * - PostgreSQL counts an astral character as one character, JavaScript without the `u`
 *   flag as two code units, so a pattern containing an unescaped `.` or a negated
 *   bracket (`[^`) can match in JS where PostgreSQL does not;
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
    [...pattern].some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f)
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
