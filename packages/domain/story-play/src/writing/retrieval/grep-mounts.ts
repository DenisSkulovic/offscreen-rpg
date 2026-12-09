import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { EditionRef } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { loadActiveDrafts } from '../../workspace/drafts/active.js';
import { refuseRead } from '../tool-effects/settle-read.js';
import {
  editionCandidates,
  grepRoot,
  grepSnapshot,
  matchContent,
  type GrepHost,
  type GrepMatch,
  type GrepMount,
  type GrepOutput,
} from './grep.js';
import type { GrepToolInput } from '../tools/workspace.js';

/**
 * The single `grep` local tool's host over every searchable mount (README "Grep safety"): the
 * path selects one mount or, when absent, all of them, as one operation with one result.
 */
export async function grepAcrossMounts(
  host: GrepHost,
  mounts: readonly GrepMount[],
  input: GrepToolInput,
): Promise<GrepOutput> {
  const trimmed = (input.path ?? '').replace(/\/+$/, '');
  let selected = mounts;
  let rest = '';
  if (trimmed !== '') {
    const mount = mounts.find(
      (m) => trimmed === m.prefix || trimmed.startsWith(`${m.prefix}/`),
    );
    const relative =
      mount === undefined
        ? undefined
        : grepRoot(trimmed.slice(mount.prefix.length));
    if (mount === undefined || relative === undefined) {
      return refuseRead(
        host,
        new LocalToolRefusal('recoverable', 'unknown-mount'),
      );
    }
    selected = [mount];
    rest = relative;
  }
  return grepSnapshot(host, selected, {
    pattern: input.pattern,
    path: rest,
    caseSensitive: input.caseSensitive ?? false,
    contextLines: input.contextLines ?? 0,
    maxResults: input.maxResults ?? 100,
  });
}

type LineMatch = Omit<GrepMatch, 'path'>;

/** One adopted edition. */
export function editionGrepMount(options: {
  readonly prefix: string;
  readonly edition: EditionRef;
  /** The alias being in the attempt's configuration; takes no row lock. */
  readonly authorize: (tx: Tx) => Promise<void>;
}): GrepMount {
  const { collectionId, edition } = options.edition;
  return {
    prefix: options.prefix,
    async scan(scan) {
      await scan.budget();
      await scan.track(() => options.authorize(scan.tx));
      for (const r of await editionCandidates(
        scan,
        options.edition,
        new Set(),
      )) {
        scan.add({
          path: r.documentPath,
          source: {
            scope: `adoption:${collectionId}@${edition}`,
            document_id: r.documentId,
            revision: edition,
          },
          matches: r.matches as LineMatch[],
        });
      }
    },
  };
}

/** The retained drafts. Their `draft` scope is neither at hand nor editable. */
export function draftGrepMount(options: {
  readonly prefix: string;
  readonly storyId: string;
}): GrepMount {
  return {
    prefix: options.prefix,
    async scan(scan) {
      const root = scan.request.path;
      await scan.budget();
      const drafts = await scan.track(() =>
        loadActiveDrafts(scan.tx, options.storyId),
      );
      await matchContent(
        scan,
        options.storyId,
        drafts.filter(
          (d) =>
            root === '' || d.path === root || d.path.startsWith(`${root}/`),
        ),
        (draft, matches) =>
          scan.add({
            path: draft.path,
            source: {
              scope: 'draft',
              document_id: draft.id,
              revision: draft.createdAtSequence,
            },
            contentDigest: draft.digest,
            matches,
          }),
      );
    },
  };
}
