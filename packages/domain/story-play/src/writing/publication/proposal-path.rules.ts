// SP-293, SP-294: what a proposal's paths get wrong against the paths the Library holds.
import {
  pathSetCollision,
  pathViolation,
} from '@offscreen/document-collections';
import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import type { Proposal } from '../../schemas/proposal.schema.js';

const SLASHES = 'must not start or end with "/" or contain an empty part';

/** The Library's path rules in words. */
const PATH_WORDS: Record<
  NonNullable<ReturnType<typeof pathViolation>>,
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

/** Each path the Library's own rule refuses, by the field that names it. */
function invalidPaths(
  field: (index: number) => string,
  paths: readonly string[],
): string[] {
  return paths.flatMap((path, index) => {
    const violation = pathViolation(path);
    return violation === undefined
      ? []
      : [`${field(index)} "${path}": ${PATH_WORDS[violation]}`];
  });
}

/** Changes that contradict each other or name a document that is not, or would not be, there. */
function conflictingChanges(
  proposal: Pick<Proposal, 'publish' | 'remove' | 'atHand'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const published = proposal.publish.map((p) => p.path);
  const removed = new Set(proposal.remove);
  const after = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...published,
  ]);
  return [
    ...published.flatMap((path, i) =>
      published.indexOf(path) < i
        ? [`publish.${String(i)}.path: ${path} is published twice`]
        : [],
    ),
    ...proposal.remove.flatMap((path, i) => {
      const at = `remove.${String(i)}`;
      if (proposal.remove.indexOf(path) < i) {
        return [`${at}: ${path} is removed twice`];
      }
      if (published.includes(path)) {
        return [`${at}: ${path} is also published`];
      }
      return live.has(path) || pathViolation(path) !== undefined
        ? []
        : [`${at}: there is no document at ${path}`];
    }),
    ...proposal.atHand.flatMap((path, i) =>
      after.has(path) || pathViolation(path) !== undefined
        ? []
        : [
            `atHand.${String(i)}: there will be no document at ${path} after this publication`,
          ],
    ),
  ];
}

/** A path that would be both a document and the folder of another. */
function folderCollisions(
  proposal: Pick<Proposal, 'publish' | 'remove'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const removed = new Set(proposal.remove);
  const paths = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...proposal.publish.map((p) => p.path),
  ]);
  const collision = pathSetCollision([...paths]);
  return collision === undefined
    ? []
    : [
        `publish: ${collision.other} is a document, so it cannot also be the folder of ${collision.path}`,
      ];
}

/** Every change the proposal names wrongly, against the paths the Library holds (SP-293, SP-294). */
export function changeProblems(
  proposal: Pick<Proposal, 'publish' | 'remove' | 'atHand'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const invalid = [
    ...invalidPaths(
      (i) => `publish.${String(i)}.path`,
      proposal.publish.map((p) => p.path),
    ),
    ...invalidPaths((i) => `remove.${String(i)}`, proposal.remove),
    ...invalidPaths((i) => `atHand.${String(i)}`, proposal.atHand),
  ];
  return [
    ...invalid,
    ...conflictingChanges(proposal, live),
    ...(invalid.length > 0 ? [] : folderCollisions(proposal, live)),
  ];
}
