import type { LibraryChanges } from '@offscreen/library';
import type { Proposal } from '../../schemas/proposal.schema.js';

/** The changes a proposal asks of the Library, with the text of each file it publishes. */
export function toLibraryChanges(
  { publish, remove }: Proposal,
  files: ReadonlyMap<string, string>,
): LibraryChanges {
  return {
    publish: publish.map(({ file, from, path }) => ({
      path,
      ...(from !== undefined && { from }),
      text: file === undefined ? undefined : files.get(file),
    })),
    remove,
  };
}
