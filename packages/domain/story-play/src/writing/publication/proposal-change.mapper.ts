import type { LibraryChanges } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';

/** The changes a proposal asks of the Library, with the text of each file it publishes. */
export function toLibraryChanges(
  { publish, remove }: Proposal,
  files: ReadonlyMap<string, string>,
): LibraryChanges {
  return {
    publish: publish.map(({ file, path, spoiler }) => ({
      path,
      text: files.get(file),
      spoiler,
    })),
    remove,
  };
}
