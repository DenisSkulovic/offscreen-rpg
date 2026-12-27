// SP-62: what the Library finds wrong in a proposal's changes, in words the Storyteller can act on.
import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import type {
  ChangeProblem,
  EditionProblem,
} from '../../library/library.types.js';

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
  remove: (index: number) => `remove.${String(index)}`,
  expected: (index: number) => `atHand.${String(index)}`,
} as const;

export function toChangeWords(problem: ChangeProblem): string {
  switch (problem.code) {
    case 'invalid_path':
      return `${FIELDS[problem.field](problem.index)} "${problem.path}": ${PATH_WORDS[problem.violation]}`;
    case 'published_twice':
      return `${FIELDS.publish(problem.index)}: ${problem.path} is published twice`;
    case 'removed_twice':
      return `${FIELDS.remove(problem.index)}: ${problem.path} is removed twice`;
    case 'also_published':
      return `${FIELDS.remove(problem.index)}: ${problem.path} is also published`;
    case 'nothing_to_remove':
      return `${FIELDS.remove(problem.index)}: there is no document at ${problem.path}`;
    case 'expected_absent':
      return `${FIELDS.expected(problem.index)}: there will be no document at ${problem.path} after this publication`;
    case 'folder_collision':
      return `publish: ${problem.other} is a document, so it cannot also be the folder of ${problem.path}`;
    case 'copy':
      return `${FIELDS.publish(problem.index)} "${problem.path}": this text is identical to the Library document ${problem.holder}, which stays as it is; publish only new or changed documents`;
  }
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
