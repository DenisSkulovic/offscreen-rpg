import type { LibraryChanges, LibraryChangeService } from '@offscreen/library';
import type { Submission } from '../../schemas/proposal.schema.js';

/** All the documents that replace what a Library holds, as its commit takes them. */
type Replacement = Exclude<
  Parameters<LibraryChangeService['commit']>[2]['changes'],
  LibraryChanges
>;

/**
 * The changes a submission asks of the Library, with the text of each file it publishes. A setup's
 * documents replace all that the Library holds (SP-361, SP-362).
 */
export function toLibraryChanges(
  submission: Submission,
  files: ReadonlyMap<string, string>,
): LibraryChanges | Replacement {
  const publish = submission.publish.map(({ file, from, path }) => ({
    path,
    ...(from !== undefined && { from }),
    text: file === undefined ? undefined : files.get(file),
  }));
  return 'passage' in submission
    ? { publish, remove: submission.remove }
    : { replaceWith: publish };
}
