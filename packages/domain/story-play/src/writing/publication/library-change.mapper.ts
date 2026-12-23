import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';

export const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The manager the story's Library is edited as (Document Collections trusts it, DC-34). */
export const toManager = (storyId: string, actorId: string) => ({
  scopeId: `story:${storyId}`,
  actorId,
});

/** The edition changes the proposal asks for, against the live documents. */
export function toLibraryChanges(
  proposal: Proposal,
  live: ReadonlyMap<string, LiveDocument>,
  files: ReadonlyMap<string, string>,
): unknown[] {
  const changes: unknown[] = [];
  for (const p of proposal.publish) {
    const body = files.get(p.file) ?? '';
    const existing = live.get(p.path);
    changes.push(
      existing === undefined
        ? {
            kind: 'create',
            path: p.path,
            title: p.path.split('/').at(-1) ?? p.path,
            mediaType: MEDIA_TYPE,
            body,
          }
        : {
            kind: 'update',
            documentId: existing.documentId,
            expectedVersionId: existing.versionId,
            path: p.path,
            body,
          },
    );
  }
  for (const path of proposal.remove) {
    const existing = live.get(path);
    if (existing !== undefined) {
      changes.push({
        kind: 'remove',
        documentId: existing.documentId,
        expectedVersionId: existing.versionId,
      });
    }
  }
  return changes;
}

/** What to do about each refusal of a published file's text. */
const BODY_WORDS: ReadonlyMap<string, string> = new Map([
  ['nul', 'holds a NUL character; write the file again without it'],
  ['ill-formed', 'holds a broken character; write the file again'],
  ['too-large', 'is too large for one document; split it into several'],
]);

/** A refusal of the edition's own rules, named by the proposal field it came from. */
export const toProposalIssue = (issue: string): string =>
  issue.replace(
    /^changes\.(\d+)\.(title|body|path)(?:: (nul|ill-formed|too-large)$)?/,
    (_, index: string, part: string, reason?: string) => {
      if (part === 'body') {
        const words = BODY_WORDS.get(reason ?? '');
        return `publish.${index}.file${words === undefined ? '' : `: ${words}`}`;
      }
      return part === 'title'
        ? `publish.${index}.path: the title, the last part of the path`
        : `publish.${index}.path`;
    },
  );
