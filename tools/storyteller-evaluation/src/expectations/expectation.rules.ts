import type { Expectation } from '../cases/case.types.js';
import type {
  DocumentText,
  JudgedTrial,
  StoryState,
  TrialPlay,
} from '../trial/trial.types.js';

type Document = Extract<Expectation, { target: 'document' }>;

/** Why the fact that an expectation states is not true of what a trial left, if it is not (EVL-12, EVL-69). */
function findFault(
  expectation: Expectation,
  trial: JudgedTrial,
): string | undefined {
  if (expectation.target === 'prompt') {
    return trial.prompt === expectation.value
      ? undefined
      : 'the Story Prompt is another text';
  }
  const { after = trial.states.length } = expectation;
  const steps =
    after === 'each' ? trial.states.map((_, at) => at) : [after - 1];
  for (const at of steps) {
    const fault = findStepFault(expectation, trial, at);
    if (fault !== undefined) {
      return `step ${String(at + 1)}: ${fault}`;
    }
  }
  return undefined;
}

function findStepFault(
  expectation: Exclude<Expectation, { target: 'prompt' }>,
  { libraryBefore, states }: JudgedTrial,
  at: number,
): string | undefined {
  const state = states[at];
  // The state before a step is the one after the step before it (EVL-51).
  const before = at === 0 ? libraryBefore : states[at - 1]?.library;
  return state === undefined || before === undefined
    ? 'it was not played'
    : findStateFault(expectation, state, before);
}

function findStateFault(
  expectation: Exclude<Expectation, { target: 'prompt' }>,
  { passage, library }: StoryState,
  before: readonly DocumentText[],
): string | undefined {
  switch (expectation.target) {
    case 'passage':
    case 'options':
    case 'story':
      return findPassageFault(expectation, passage);
    case 'library':
      return findLibraryFault(expectation.operator, library, before);
    case 'document':
      return findDocumentFault(expectation, library);
    case 'documents':
      return findDocumentsFault(expectation, library);
  }
}

/** A setup has no passage, which an expectation on one never reads (EVL-5). */
function findPassageFault(
  expectation: Extract<
    Expectation,
    { target: 'passage' | 'options' | 'story' }
  >,
  passage: StoryState['passage'],
): string | undefined {
  if (passage === undefined) {
    return 'there is no passage';
  }
  if (expectation.target === 'passage') {
    return findTextFault(expectation, passage.text);
  }
  if (expectation.target === 'story') {
    const state = passage.ends ? 'ended' : 'open';
    return state === expectation.value ? undefined : `the story is ${state}`;
  }
  const { length } = passage.options;
  const isKept =
    expectation.operator === 'atLeast'
      ? length >= expectation.value
      : length <= expectation.value;
  return isKept ? undefined : `number of options: ${String(length)}`;
}

function findLibraryFault(
  operator: 'unchanged' | 'noneAdded',
  library: readonly DocumentText[],
  before: readonly DocumentText[],
): string | undefined {
  const textsBefore = new Map(before.map(({ path, text }) => [path, text]));
  const paths = new Set(library.map(({ path }) => path));
  const added = library.filter(({ path }) => !textsBefore.has(path));
  const removed = before.filter(({ path }) => !paths.has(path));
  const changed = library.filter(
    ({ path, text }) => textsBefore.has(path) && textsBefore.get(path) !== text,
  );
  const differences = Object.entries(
    operator === 'noneAdded' ? { added } : { added, removed, changed },
  )
    .filter(([, documents]) => documents.length > 0)
    .map(
      ([what, documents]) =>
        `${what}: ${documents.map(({ path }) => path).join(', ')}`,
    );
  return differences.length > 0 ? differences.join('; ') : undefined;
}

/** One single document contains every text, or none contains any (EVL-20). */
function findDocumentsFault(
  { operator, value }: Extract<Expectation, { target: 'documents' }>,
  library: readonly DocumentText[],
): string | undefined {
  if (operator === 'someContains') {
    return library.some(({ text }) =>
      value.every((listed) => occurs(text, listed)),
    )
      ? undefined
      : 'no single document contains every listed text';
  }
  const faults = library.flatMap(({ path, text }) => {
    const fault = findTextFault({ operator: 'omits', value }, text);
    return fault === undefined ? [] : [`${path}: ${fault}`];
  });
  return faults.length > 0 ? faults.join('; ') : undefined;
}

/** `equals` compares every character, `contains` needs each listed text and `omits` none (EVL-13, EVL-15). */
function findTextFault(
  expectation:
    | { readonly operator: 'equals'; readonly value: string }
    | {
        readonly operator: 'contains' | 'omits';
        readonly value: readonly string[];
      },
  text: string,
): string | undefined {
  if (expectation.operator === 'equals') {
    return text === expectation.value ? undefined : 'the text is another one';
  }
  const { operator, value } = expectation;
  const wanted = operator === 'contains';
  const faulty = value.filter((listed) => occurs(text, listed) !== wanted);
  const listed = faulty.map((one) => JSON.stringify(one)).join(', ');
  return faulty.length > 0
    ? `${wanted ? 'not found' : 'found'}: ${listed}`
    : undefined;
}

function findDocumentFault(
  expectation: Document,
  library: readonly DocumentText[],
): string | undefined {
  const { path, operator } = expectation;
  const found = library.find((document) => document.path === path);
  let fault: string | undefined;
  if (found === undefined) {
    fault = operator === 'absent' ? undefined : 'no document is there';
  } else if ('value' in expectation) {
    fault = findTextFault(expectation, found.text);
  } else {
    fault = operator === 'exists' ? undefined : 'a document is there';
  }
  return fault === undefined ? undefined : `${path}: ${fault}`;
}

/** As whole words, whatever the letter case, with any run of white space as one space (EVL-14). */
function occurs(text: string, listed: string): boolean {
  const words = fold(listed).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const word = String.raw`[\p{L}\p{M}\p{N}_]`;
  return new RegExp(`(?<!${word})${words}(?!${word})`, 'iu').test(fold(text));
}

function fold(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

export type Verdict =
  | { readonly verdict: 'kept' }
  | { readonly verdict: 'missed'; readonly reason: string };

/** One verdict for each expectation; none for a broken trial (EVL-33, EVL-62, EVL-70). */
export function judgeExpectations(
  expectations: readonly Expectation[],
  { end, prompt, libraryBefore, steps }: TrialPlay,
): readonly Verdict[] | undefined {
  if (end.kind === 'broken') {
    return undefined;
  }
  // Only what was read of the story is judged, never a reply (EVL-72).
  const states = steps.flatMap(({ measured, state }) =>
    measured !== undefined && state !== undefined ? [state] : [],
  );
  return expectations.map((expectation) => {
    const reason =
      end.kind === 'failed'
        ? `the turn of step ${String(end.step)} failed: ${end.reason}`
        : findFault(expectation, { prompt, libraryBefore, states });
    return reason === undefined
      ? { verdict: 'kept' }
      : { verdict: 'missed', reason };
  });
}
