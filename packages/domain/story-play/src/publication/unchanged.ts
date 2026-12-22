// SP-62: documents already in the Library stay as they are; a publication does not copy one.
import type { Proposal } from '../schemas/proposal.js';
import type { Live } from './publish-proposal.js';

/** The Library as it stands: its live documents, and how a document's text is read. */
export interface HeldLibrary {
  readonly live: ReadonlyMap<string, Live>;
  readonly textOf: (document: Live) => Promise<string | undefined>;
}

/**
 * The path of another document that holds exactly this text and stays beside it: one the proposal
 * neither removes nor publishes with a different text.
 */
async function holderOf(
  library: HeldLibrary,
  { path, text }: { path: string; text: string },
  leaving: (path: string, text: string) => boolean,
): Promise<string | undefined> {
  const own = library.live.get(path);
  if (own !== undefined && (await holds(library, own, text))) {
    return undefined;
  }
  for (const [other, document] of library.live) {
    const stays = other !== path && !leaving(other, text);
    if (stays && (await holds(library, document, text))) {
      return other;
    }
  }
  return undefined;
}

const holds = async (library: HeldLibrary, document: Live, text: string) =>
  document.utf8Bytes === Buffer.byteLength(text) &&
  (await library.textOf(document)) === text;

/**
 * Each publish entry that names a missing workspace file, or copies a document the Library keeps
 * to another path. A document's own unchanged text changes nothing and is accepted.
 */
export async function publishedAgain(
  library: HeldLibrary,
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): Promise<string[]> {
  const { files, passage } = texts;
  const passageFile =
    'file' in proposal.passage ? proposal.passage.file : undefined;
  const removed = new Set(proposal.remove);
  const written = new Map(
    proposal.publish.map(({ path, file }) => [path, files.get(file)]),
  );
  const leaving = (path: string, text: string) =>
    removed.has(path) || (written.get(path) ?? text) !== text;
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
    if (file === passageFile || text === passage) {
      problems.push(
        `publish.${String(i)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`,
      );
      continue;
    }
    const holder = await holderOf(library, { path, text }, leaving);
    if (holder !== undefined) {
      problems.push(
        `publish.${String(i)}.path "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents`,
      );
    }
  }
  return problems;
}
