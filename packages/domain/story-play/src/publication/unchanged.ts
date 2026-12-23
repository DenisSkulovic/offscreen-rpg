// SP-62: documents already in the Library stay as they are; a publication does not copy one.
import { calculateDigest } from '@offscreen/text-versioning';
import type { Proposal } from '../schemas/proposal.js';
import type { Live } from './publish-proposal.js';

type Library = ReadonlyMap<string, Live>;

/**
 * The path of another document that holds exactly this text and stays beside it: one the proposal
 * neither removes nor publishes with a different text.
 */
function holderOf(
  library: Library,
  { path, text }: { path: string; text: string },
  leaving: (path: string, text: string) => boolean,
): string | undefined {
  const digest = calculateDigest(text);
  if (library.get(path)?.digest === digest) {
    return undefined;
  }
  for (const [other, document] of library) {
    if (document.digest === digest && !leaving(other, text)) {
      return other;
    }
  }
  return undefined;
}

/**
 * Each publish entry that names a missing workspace file, or copies a document the Library keeps
 * to another path. A document's own unchanged text changes nothing and is accepted.
 */
export function publishedAgain(
  library: Library,
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): string[] {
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
      const held = [file, path].find((p) => library.has(p));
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
    const holder = holderOf(library, { path, text }, leaving);
    if (holder !== undefined) {
      problems.push(
        `publish.${String(i)}.path "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents`,
      );
    }
  }
  return problems;
}
