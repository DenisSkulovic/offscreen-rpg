import { AnswerReplayState } from '@offscreen/models/execution';
import { z } from 'zod';

import { answerSchema, evaluationCaseSchema } from './case.schema.js';
import type { EvaluationCase } from './case.schema.js';
import {
  ANSWER_FILE,
  CONTENT_FILE,
  INSTRUCTIONS_FILE,
  LIBRARY,
  RECORDINGS,
} from './case.types.js';
import type { FolderEntry, PlayableCase } from './case.types.js';

/** What stands in the folder of one case. */
export interface FoundCase {
  /** Everything in the folder, by its path from there. */
  readonly entries: readonly FolderEntry[];
  /** The text of `case.json`, when it is there as a file. */
  readonly content: string | undefined;
  /** The text of `answers/meets.json`, when it is there as a file. */
  readonly answer: string | undefined;
  /** The keys of the built-in Storytellers. */
  readonly profiles: readonly string[];
  /** The files of `recordings/` that are files of a case, with their texts. */
  readonly recordings: readonly {
    readonly path: string;
    readonly text: string;
  }[];
}

type Expectation = EvaluationCase['expect'][number];
type Step = EvaluationCase['steps'][number];

export type JudgedCase =
  | ({ readonly kind: 'whole' } & Pick<
      PlayableCase,
      'content' | 'answer' | 'recordings'
    >)
  | { readonly kind: 'refused'; readonly refusals: readonly string[] };

interface ReadFile<T> {
  readonly value?: T;
  readonly refusals: readonly string[];
}

/** What only a passage has, and no setup. */
const OF_A_PASSAGE: readonly string[] = ['passage', 'options', 'story'];

/** The case when it is whole, and otherwise everything that is wrong with it, each with its file. */
export function judgeCase(found: FoundCase): JudgedCase {
  const content = readJson(CONTENT_FILE, found.content, evaluationCaseSchema);
  const answer = readJson(ANSWER_FILE, found.answer, answerSchema);
  const recordings = found.recordings.map(({ path, text }) => ({
    path,
    trial: Number(path.slice(RECORDINGS.length, -'.json'.length)),
    answers: readAnswers(text),
  }));
  const refusals = [
    ...listFileRefusals(found.entries),
    ...recordings
      .filter(({ answers }) => answers === undefined)
      .map(({ path }) => `${path}: is not a list of recorded answers`),
    ...content.refusals,
    ...answer.refusals,
    ...(content.value === undefined
      ? []
      : listContentRefusals(content.value, found)),
    ...(content.value === undefined || answer.value === undefined
      ? []
      : listAnswerRefusals(content.value.steps, answer.value)),
  ];
  return content.value === undefined ||
    answer.value === undefined ||
    refusals.length > 0
    ? { kind: 'refused', refusals }
    : {
        kind: 'whole',
        content: content.value,
        answer: answer.value,
        recordings: recordings
          .map(({ trial, answers = [] }) => ({ trial, answers }))
          .toSorted((one, other) => one.trial - other.trial),
      };
}

/** The recorded answers of a file, if it holds at least one and a replay takes them all (EVL-82). */
function readAnswers(text: string): readonly unknown[] | undefined {
  try {
    const answers = z.array(z.unknown()).min(1).parse(JSON.parse(text));
    // Throws on an answer that is not in the form of Models.
    new AnswerReplayState(answers);
    return answers;
  } catch {
    return undefined;
  }
}

function readJson<T>(
  file: string,
  text: string | undefined,
  schema: z.ZodType<T>,
): ReadFile<T> {
  if (text === undefined) {
    return { refusals: [] };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { refusals: [`${file}: is no JSON`] };
  }
  const read = schema.safeParse(json);
  return read.success
    ? { value: read.data, refusals: [] }
    : {
        refusals: read.error.issues.map(({ path, message }) =>
          [file, path.join('.'), message]
            .filter((part) => part !== '')
            .join(': '),
        ),
      };
}

/** EVL-1. */
function listFileRefusals(entries: readonly FolderEntry[]): string[] {
  const files = entries.filter(({ kind }) => kind !== 'folder');
  const missing = [CONTENT_FILE, ANSWER_FILE].filter(
    (required) => !files.some(({ path }) => path === required),
  );
  return [
    ...missing.map((path) => `${path}: is missing`),
    ...files
      .filter(({ kind }) => kind === 'other')
      .map(({ path }) => `${path}: is a link, or no regular file`),
    ...files
      .filter(({ path, kind }) => kind === 'file' && !isFileOfCase(path))
      .map(({ path }) => `${path}: is no file of a case`),
  ];
}

function isFileOfCase(path: string): boolean {
  return (
    [CONTENT_FILE, ANSWER_FILE, INSTRUCTIONS_FILE].includes(path) ||
    isDocument(path) ||
    isRecording(path)
  );
}

/** Whether this is the file of the recording of a trial (EVL-82). */
export function isRecording(path: string): boolean {
  return /^recordings\/[1-9]\d*\.json$/u.test(path);
}

function isDocument(path: string): boolean {
  return path.startsWith(LIBRARY) && path.endsWith('.md');
}

/** What the form of `case.json` alone cannot show. */
function listContentRefusals(
  content: EvaluationCase,
  { entries, profiles }: FoundCase,
): string[] {
  const library = entries
    .filter(({ path, kind }) => kind === 'file' && isDocument(path))
    .map(({ path }) => path.slice(LIBRARY.length));
  const steps = [...content.history.map(({ step }) => step), ...content.steps];
  return [
    ...(profiles.includes(content.profile)
      ? []
      : [`profile: "${content.profile}" is no built-in Storyteller`]),
    ...content.atHand
      .filter((path) => !library.includes(path))
      .map((path) => `atHand: "${path}" is not in library/`),
    ...listOrderRefusals(steps, library.length > 0),
    ...content.expect.flatMap((expectation, index) =>
      listReadingRefusals(expectation, content.steps).map(
        (why) => `expect.${String(index)}${why}`,
      ),
    ),
  ].map((refusal) => `${CONTENT_FILE}: ${refusal}`);
}

/** EVL-7. */
function listOrderRefusals(
  steps: readonly Step[],
  hasLibrary: boolean,
): string[] {
  const beginning = hasLibrary ? ['opening'] : ['setup', 'opening'];
  const isInOrder = steps.every((step, index) =>
    index < beginning.length
      ? step === beginning[index]
      : typeof step === 'object',
  );
  return isInOrder
    ? []
    : [
        `steps: a case ${hasLibrary ? 'with' : 'without'} library/ begins with ${beginning.join(', ')}, and then chooses`,
      ];
}

/** Whether the expectation reads a step that is there and has its target (EVL-5, EVL-6). */
function listReadingRefusals(
  expectation: Expectation,
  steps: readonly Step[],
): string[] {
  if (expectation.target === 'prompt') {
    return [];
  }
  const { target, after = steps.length } = expectation;
  if (after !== 'each' && after > steps.length) {
    return [`.after: the case measures ${String(steps.length)} steps`];
  }
  const read = after === 'each' ? steps : [steps[after - 1]];
  return OF_A_PASSAGE.includes(target) && read.includes('setup')
    ? [`: a setup has no ${target}`]
    : [];
}

/** EVL-41. */
function listAnswerRefusals(
  steps: readonly Step[],
  answer: readonly unknown[],
): string[] {
  return answer.length === steps.length
    ? []
    : [
        `${ANSWER_FILE}: has replies for ${String(answer.length)} steps, and the case measures ${String(steps.length)}`,
      ];
}
