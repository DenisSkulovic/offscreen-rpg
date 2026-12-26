// The promises of a set and the promise each statement keeps. Part of trace rule 10.
import { STATEMENT, textAt } from './check-trace-statements.ts';

const MAX_PROMISES = 12;
const MAX_REASONS = 2;
const PROMISE = /^- \*\*([A-Z]{2,5}-P\d+)\*\*/;
const NAMED = /^- \*\*[A-Z]{2,5}-P\d+\*\* \*\*[^*]+\.\*\* \S/;
/** A link to another file: not to a heading of the set or to the set by its name. */
const SERVES = /\bFor: .*\]\((?!#|(?:\.\/)?REQUIREMENTS\.md)[^)]+\)/;
const REASONS = /\(for ([A-Z]{2,5}-P\d+(?:, [A-Z]{2,5}-P\d+)*)\)/g;
/** What a statement ends with. */
const ENDING =
  /\((?:for [A-Z]{2,5}-P\d+(?:, [A-Z]{2,5}-P\d+)*|no reason found)\)$/;
const NO_REASON = '(no reason found)';

const withoutCode = (text: string): string =>
  text.replace(/`[^`]*`/g, '``').trimEnd();

type Entry = Readonly<{ id: string; text: string }>;

/** Every entry of the text that begins with an ID of this form, with its continued lines and without its code. */
function entriesOf(text: string, form: RegExp): Entry[] {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => {
    const id = form.exec(line)?.[1];
    return id === undefined
      ? []
      : [{ id, text: withoutCode(textAt(lines, at).join(' ')) }];
  });
}

const reasonsOf = ({ text }: Entry): string[] =>
  [...text.matchAll(REASONS)].flatMap(([, ids = '']) => ids.split(', '));

function promiseFindings(
  promises: readonly Entry[],
  kept: ReadonlySet<string>,
): string[] {
  const ids = promises.map(({ id }) => id);
  const twice = new Set(ids.filter((id, at) => ids.indexOf(id) !== at));
  return [
    ...(promises.length > MAX_PROMISES
      ? [
          `the set makes ${String(promises.length)} promises; at most ${String(MAX_PROMISES)}`,
        ]
      : []),
    ...[...twice].map((id) => `${id} is declared twice`),
    ...promises.flatMap(({ id, text }) => [
      ...(NAMED.test(text) ? [] : [`${id} has no name in bold`]),
      ...(SERVES.test(text)
        ? []
        : [`${id} has no \`For:\` line that links what it serves`]),
      ...(kept.has(id) ? [] : [`no statement keeps ${id}`]),
    ]),
  ];
}

function reasonFindings(
  statement: Entry,
  promised: ReadonlySet<string>,
  openQuestions: string,
): string[] {
  const { id, text } = statement;
  const reasons = reasonsOf(statement);
  if (!ENDING.test(text)) {
    return [`${id} does not end with the promise it keeps`];
  }
  if (text.includes(NO_REASON)) {
    return [
      ...(reasons.length > 0
        ? [`${id} names a promise and also says that no reason was found`]
        : []),
      ...(new RegExp(`\\b${id}\\b`).test(openQuestions)
        ? []
        : [`${id} has no reason and is not under Open questions`]),
    ];
  }
  return [
    ...([...text.matchAll(REASONS)].length > 1
      ? [`${id} names promises in more than one place`]
      : []),
    ...(reasons.length > MAX_REASONS
      ? [`${id} names more than two promises`]
      : []),
    ...reasons
      .filter((reason) => !promised.has(reason))
      .map(
        (reason) => `${id} serves ${reason}, which the set does not promise`,
      ),
  ];
}

/** The entries of the Promises section that are none of this set's promises. */
function strayFindings(section: string, prefix: string | undefined): string[] {
  return section.split('\n').flatMap((line) => {
    if (!line.startsWith('- ')) {
      return [];
    }
    const id = PROMISE.exec(line)?.[1];
    if (id === undefined) {
      return [`Promises holds an entry that is no promise: "${line.slice(2)}"`];
    }
    return prefix === undefined || id.startsWith(`${prefix}-`)
      ? []
      : [`${id} does not have the prefix of the set`];
  });
}

type SetText = Readonly<{
  prefix: string | undefined;
  /** The whole set. */
  text: string;
  /** The body of its Promises section. */
  promises: string;
  openQuestions: string;
}>;

/** What is wrong with the promises of a set and with the reasons of its statements. */
export function promisesFindings(set: SetText): string[] {
  const promises = entriesOf(set.promises, PROMISE);
  const statements = entriesOf(set.text, STATEMENT);
  const promised = new Set(promises.map(({ id }) => id));
  const kept = new Set(statements.flatMap(reasonsOf));
  return [
    ...strayFindings(set.promises, set.prefix),
    ...promiseFindings(promises, kept),
    ...statements.flatMap((statement) =>
      reasonFindings(statement, promised, set.openQuestions),
    ),
  ];
}
