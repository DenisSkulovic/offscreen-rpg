// The form of a set's statements and what its text may not hold. Part of trace rule 10.
import { STATEMENT, textAt } from './check-trace-statements.ts';

const MAX_WORDS = 60;
/** A full stop, then a capital letter, a name in code or bold: the next sentence. */
const NEXT_SENTENCE =
  /(?:[a-z0-9)\]`*"](?<!\b(?:e\.g|i\.e|vs|cf))\.|\.["”)]) (?=[A-Z`*[])/;
const HISTORY =
  /\b20\d\d-\d\d-\d\d\b|\b[Aa]pproved by the owner\b|\b[Rr]atified\b|\/blob\/[0-9a-f]{40}|\([Uu]nverified\b|\bNOT RUN\b/g;

/** Text without its code, where a date is a value and not history. */
const withoutCode = (text: string): string => text.replace(/`[^`\n]*`/g, '``');

/** The text a reader sees: a link without its target. */
export const withoutTargets = (text: string): string =>
  text.replace(/\]\([^)]*\)/g, ']');

const wordsIn = (statement: string): number =>
  withoutTargets(statement)
    .replace(/^\s*- \*\*[A-Z]+-\d+\*\*/, '')
    .split(/\s+/)
    .filter((word) => /[A-Za-z0-9]/.test(word)).length;

/** The departures of the statements from their form, and the history the text holds. */
export function statementFindings(text: string): string[] {
  const lines = text.split('\n');
  const formed = lines.flatMap((line, at) => {
    const id = STATEMENT.exec(line)?.[1];
    if (id === undefined) {
      return [];
    }
    const own = textAt(lines, at);
    return [
      ...(wordsIn(own.join(' ')) > MAX_WORDS
        ? [`${id} has more than ${String(MAX_WORDS)} words`]
        : []),
      ...(own.some((each) => NEXT_SENTENCE.test(withoutTargets(each)))
        ? [`${id} has two sentences on one line`]
        : []),
    ];
  });
  const history = new Set(withoutCode(text).match(HISTORY) ?? []);
  return [
    ...formed,
    ...[...history].map((each) => `the text holds history: "${each}"`),
  ];
}
