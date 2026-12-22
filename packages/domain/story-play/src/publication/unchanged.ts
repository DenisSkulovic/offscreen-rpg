// SP-62: documents already in the Library stay as they are; a publication neither copies one nor
// writes it again unchanged.
import { readDocumentAt } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { Proposal } from '../schemas/proposal.js';
import type { Live } from './publish-proposal.js';

interface Library {
  readonly collectionId: string;
  readonly edition: number;
}

async function textOf(tx: Tx, ref: Library, document: Live) {
  const read = await readDocumentAt(tx, {
    ref,
    documentId: document.documentId,
    versionId: document.versionId,
    authorize: () => Promise.resolve(),
  });
  return read.kind === 'ok' ? read.text : undefined;
}

/** The path of a document that holds exactly this text and would stay beside it. */
async function holderOf(
  tx: Tx,
  library: Library & { readonly live: ReadonlyMap<string, Live> },
  text: string,
  removed: ReadonlySet<string>,
): Promise<string | undefined> {
  const size = Buffer.byteLength(text);
  for (const [path, document] of library.live) {
    const candidate = document.utf8Bytes === size && !removed.has(path);
    if (candidate && (await textOf(tx, library, document)) === text) {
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
  tx: Tx,
  library: Library & { readonly live: ReadonlyMap<string, Live> },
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
    const holder = await holderOf(tx, library, text, removed);
    if (holder !== undefined) {
      problems.push(
        `publish.${String(i)}.path "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents`,
      );
    }
  }
  return problems;
}
