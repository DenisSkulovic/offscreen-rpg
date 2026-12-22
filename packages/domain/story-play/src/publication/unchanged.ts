// SP-62: documents already in the Library stay as they are; a publication neither copies one nor
// writes it again unchanged.
import type { Proposal } from '../schemas/proposal.js';
import type { Live } from './publish-proposal.js';

/** The Library as it stands: its live documents, and how a document's text is read. */
export interface HeldLibrary {
  readonly live: ReadonlyMap<string, Live>;
  readonly textOf: (document: Live) => Promise<string | undefined>;
}

/** The path of a document that holds exactly this text and would stay beside it. */
async function holderOf(
  library: HeldLibrary,
  text: string,
  removed: ReadonlySet<string>,
): Promise<string | undefined> {
  const size = Buffer.byteLength(text);
  for (const [path, document] of library.live) {
    const candidate = document.utf8Bytes === size && !removed.has(path);
    if (candidate && (await library.textOf(document)) === text) {
      return path;
    }
  }
  return undefined;
}

/**
 * Each publish entry that names a missing workspace file, or holds the text of a document the
 * Library already has. A document the same proposal removes may be published elsewhere (a move).
 */
export async function publishedAgain(
  library: HeldLibrary,
  proposal: Proposal,
  files: ReadonlyMap<string, string>,
): Promise<string[]> {
  const removed = new Set(proposal.remove);
  const problems: string[] = [];
  for (const [i, { file, path }] of proposal.publish.entries()) {
    const text = files.get(file);
    if (text === undefined) {
      const held = [file, path].find((p) => library.live.has(p));
      problems.push(
        held === undefined
          ? `${file}: the workspace has no such file`
          : `${file}: the workspace has no such file; the Library already holds ${held}, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text`,
      );
      continue;
    }
    const holder = await holderOf(library, text, removed);
    if (holder !== undefined) {
      problems.push(
        `publish.${String(i)}.path "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents`,
      );
    }
  }
  return problems;
}
