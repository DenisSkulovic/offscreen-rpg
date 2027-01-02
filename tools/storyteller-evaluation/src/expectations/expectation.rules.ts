import type { Expectation } from '../cases/case.types.js';
import type {
  DocumentText,
  JudgedTrial,
  StoryState,
  TrialPlay,
} from '../trial/trial.types.js';

type Passage = Extract<Expectation, { target: 'passage' }>;
type Document = Extract<Expectation, { target: 'document' }>;

/** Whether the fact that an expectation states is true of what a trial left (EVL-12). */
function isKept(
  expectation: Expectation,
  { prompt, libraryBefore, states }: JudgedTrial,
): boolean {
  if (expectation.target === 'prompt') {
    return prompt === expectation.value;
  }
  const { after = states.length } = expectation;
  const steps = after === 'each' ? states.map((_, at) => at) : [after - 1];
  return steps.every((at) => {
    const state = states[at];
    // The state before a step is the one after the step before it (EVL-51).
    const before = at === 0 ? libraryBefore : states[at - 1]?.library;
    return (
      state !== undefined &&
      before !== undefined &&
      holds(expectation, state, before)
    );
  });
}

function holds(
  expectation: Exclude<Expectation, { target: 'prompt' }>,
  { passage, library }: StoryState,
  before: readonly DocumentText[],
): boolean {
  switch (expectation.target) {
    case 'passage':
    case 'options':
    case 'story':
      return holdsPassage(expectation, passage);
    case 'library':
      return holdsLibrary(expectation.operator, library, before);
    case 'document':
      return holdsDocument(expectation, library);
    case 'documents':
      return holdsDocuments(expectation, library);
  }
}

/** A setup has no passage, which an expectation on one never reads (EVL-5). */
function holdsPassage(
  expectation: Extract<
    Expectation,
    { target: 'passage' | 'options' | 'story' }
  >,
  passage: StoryState['passage'],
): boolean {
  if (passage === undefined) {
    return false;
  }
  if (expectation.target === 'passage') {
    return holdsText(expectation, passage.text);
  }
  if (expectation.target === 'story') {
    return passage.ends === (expectation.value === 'ended');
  }
  const { length } = passage.options;
  return expectation.operator === 'atLeast'
    ? length >= expectation.value
    : length <= expectation.value;
}

function holdsLibrary(
  operator: 'unchanged' | 'noneAdded',
  library: readonly DocumentText[],
  before: readonly DocumentText[],
): boolean {
  if (operator === 'noneAdded') {
    return library.every(({ path }) =>
      before.some((document) => document.path === path),
    );
  }
  return (
    library.length === before.length &&
    library.every(({ path, text }) =>
      before.some(
        (document) => document.path === path && document.text === text,
      ),
    )
  );
}

/** One single document contains every text, or none contains any (EVL-20). */
function holdsDocuments(
  { operator, value }: Extract<Expectation, { target: 'documents' }>,
  library: readonly DocumentText[],
): boolean {
  const isFound = (text: string) => (listed: string) => occurs(text, listed);
  return operator === 'someContains'
    ? library.some(({ text }) => value.every(isFound(text)))
    : !library.some(({ text }) => value.some(isFound(text)));
}

/** `equals` compares every character, `contains` needs each listed text and `omits` none (EVL-13, EVL-15). */
function holdsText(
  expectation: Passage | Extract<Document, { value: unknown }>,
  text: string,
): boolean {
  if (expectation.operator === 'equals') {
    return text === expectation.value;
  }
  const { operator, value } = expectation;
  return value.every(
    (listed) => occurs(text, listed) === (operator === 'contains'),
  );
}

function holdsDocument(
  expectation: Document,
  library: readonly DocumentText[],
): boolean {
  const found = library.find(({ path }) => path === expectation.path);
  if (found === undefined) {
    return expectation.operator === 'absent';
  }
  return 'value' in expectation
    ? holdsText(expectation, found.text)
    : expectation.operator === 'exists';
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

export type Verdict = 'kept' | 'missed';

/** One verdict for each expectation; none for a broken trial (EVL-33, EVL-62). */
export function judgeExpectations(
  expectations: readonly Expectation[],
  { end, prompt, libraryBefore, steps }: TrialPlay,
): readonly Verdict[] | undefined {
  if (end.kind === 'broken') {
    return undefined;
  }
  const states = steps.flatMap(({ measured, state }) =>
    measured !== undefined && state !== undefined ? [state] : [],
  );
  return expectations.map((expectation) =>
    end.kind === 'played' &&
    isKept(expectation, { prompt, libraryBefore, states })
      ? 'kept'
      : 'missed',
  );
}
