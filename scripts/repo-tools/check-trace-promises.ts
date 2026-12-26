// The promises of a set and the promise each statement keeps. Part of trace rule 10.
import { STATEMENT, textAt } from './check-trace-statements.ts';

const MAX_PROMISES = 12;
const MAX_REASONS = 2;
const PROMISE = /^- \*\*([A-Z]{2,5}-P\d+)\*\*/;
const NAMED = /^- \*\*[A-Z]{2,5}-P\d+\*\* \*\*[^*]+\.\*\* \S/;
/** A link to another file; one that begins with `#` stays inside the set. */
const SERVES = /\bFor: .*\]\((?!#)[^)]+\)/;
const REASON = /\(for ([A-Z]{2,5}-P\d+(?:, [A-Z]{2,5}-P\d+)*)\)/;
const NO_REASON = '(no reason found)';

type Entry = Readonly<{ id: string; text: string }>;

/** Every entry of the text that begins with an ID of this form, with its continued lines. */
function entriesOf(text: string, form: RegExp): Entry[] {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => {
    const id = form.exec(line)?.[1];
    return id === undefined ? [] : [{ id, text: textAt(lines, at).join(' ') }];
  });
}

const reasonsOf = ({ text }: Entry): string[] =>
  REASON.exec(text)?.[1]?.split(', ') ?? [];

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
  if (reasons.length === 0) {
    return [`${id} names no promise it serves`];
  }
  return [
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

type SetText = Readonly<{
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
    ...promiseFindings(promises, kept),
    ...statements.flatMap((statement) =>
      reasonFindings(statement, promised, set.openQuestions),
    ),
  ];
}
