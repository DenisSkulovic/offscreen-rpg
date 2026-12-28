// SP-62: what the Library finds wrong in a proposal's changes, in words the Storyteller can act on.
import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import type { ChangeProblem, EditionProblem } from '@offscreen/library';
import type { Proposal } from '../../schemas/proposal.schema.js';

const SLASHES = 'must not start or end with "/" or contain an empty part';

/** The Library's path rules in words. */
const PATH_WORDS: Record<
  Extract<ChangeProblem, { code: 'invalid_path' }>['violation'],
  string
> = {
  not_string: 'must be text',
  not_nfc: 'must use composed (NFC) characters',
  ill_formed: 'holds a broken character',
  too_long: `is too long: at most ${String(DOCUMENT_LIMITS.pathUnits)} characters and ${String(DOCUMENT_LIMITS.pathBytes)} bytes`,
  too_many_segments: `has too many parts: at most ${String(DOCUMENT_LIMITS.pathSegments)}`,
  empty_segment: SLASHES,
  dot_segment: 'must not contain a "." or ".." part',
  forbidden_character:
    'must not contain a control character, a backslash or a colon',
};

/** The proposal's field for each list of the changes. */
const FIELDS = {
  publish: (index: number) => `publish.${String(index)}.path`,
  from: (index: number) => `publish.${String(index)}.from`,
  remove: (index: number) => `remove.${String(index)}`,
  expected: (index: number) => `atHand.${String(index)}`,
} as const;

/** A problem of one entry that is told by its place and path alone. */
type EntryProblem = Exclude<
  ChangeProblem,
  { code: 'invalid_path' | 'folder_collision' | 'copy' }
>;

const ENTRY_WORDS: Record<
  EntryProblem['code'],
  (index: number, path: string, publish: Proposal['publish']) => string
> = {
  published_twice: (index, path) =>
    `${FIELDS.publish(index)}: ${path} is published twice`,
  removed_twice: (index, path) =>
    `${FIELDS.remove(index)}: ${path} is removed twice`,
  also_published: (index, path) =>
    `${FIELDS.remove(index)}: ${path} is also published`,
  also_moved: (index, path) =>
    `${FIELDS.remove(index)}: ${path} is also moved, which leaves nothing there; take it out of remove`,
  moved_twice: (index, path) =>
    `${FIELDS.from(index)}: ${path} is already moved by another entry; a document has one new path`,
  nothing_to_move: (index, path, publish) => {
    const anew =
      publish[index]?.file === undefined
        ? ''
        : ', or leave from out to publish the file as a new document';
    return `${FIELDS.from(index)}: there is no document at ${path}; give the path it has now${anew}`;
  },
  occupied: (index, path) =>
    `${FIELDS.publish(index)}: ${path} already holds a document; move or remove that one too, or choose another path`,
  nothing_to_remove: (index, path) =>
    `${FIELDS.remove(index)}: there is no document at ${path}`,
  expected_absent: (index, path) =>
    `${FIELDS.expected(index)}: there will be no document at ${path} after this publication`,
};

/** A copy, and how to move the document instead, unless another entry already moves it. */
function toCopyWords(
  { index, path, holder }: Extract<ChangeProblem, { code: 'copy' }>,
  publish: Proposal['publish'],
): string {
  const move = publish.some((entry) => entry.from === holder)
    ? ''
    : `, or move it by giving from "${holder}"`;
  return `${FIELDS.publish(index)} "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents${move}`;
}

export function toChangeWords(
  problem: ChangeProblem,
  publish: Proposal['publish'],
): string {
  if (problem.code === 'invalid_path') {
    return `${FIELDS[problem.field](problem.index)} "${problem.path}": ${PATH_WORDS[problem.violation]}`;
  }
  if (problem.code === 'folder_collision') {
    return `publish: ${problem.other} is a document, so it cannot also be the folder of ${problem.path}`;
  }
  if (problem.code === 'copy') {
    return toCopyWords(problem, publish);
  }
  return ENTRY_WORDS[problem.code](problem.index, problem.path, publish);
}

/** What to do about each refusal of a published file's text. */
const BODY_WORDS = {
  nul: 'holds a NUL character; write the file again without it',
  ill_formed: 'holds a broken character; write the file again',
  too_large: 'is too large for one document; split it into several',
} as const;

/** A refusal of the edition's own rules, named by the proposal field it came from. */
export function toEditionWords(problem: EditionProblem): string {
  if (problem.code === 'refused_edition') {
    return problem.issue;
  }
  const { index, part, reason, detail } = problem;
  const entry = `publish.${String(index)}`;
  if (part === 'body') {
    const words = reason === undefined ? '' : `: ${BODY_WORDS[reason]}`;
    return `${entry}.file${words}${detail}`;
  }
  return part === 'title'
    ? `${entry}.path: the title, the last part of the path${detail}`
    : `${entry}.path${detail}`;
}
