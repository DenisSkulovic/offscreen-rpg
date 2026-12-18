import {
  FilesystemError,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { WorkingArea } from './views.js';

/** Writer mission mounts of the working areas (WSP E2 §4). */
const MOUNT_AREAS = Object.freeze({
  story: 'candidate',
  scratch: 'scratch',
} as const satisfies Record<string, WorkingArea>);

export interface MountPath {
  readonly area: WorkingArea;
  /** Mount-relative, without a leading slash; '' is the mount root. */
  readonly rest: string;
}

/** `/story/a.md` → candidate `a.md`; `undefined` for any other mount or a relative path. */
export function splitMountPath(path: string): MountPath | undefined {
  const match = /^\/(story|scratch)(?:\/(.*))?$/.exec(path);
  if (match === null) {
    return undefined;
  }
  return {
    area: match[1] === 'story' ? MOUNT_AREAS.story : MOUNT_AREAS.scratch,
    rest: match[2] ?? '',
  };
}

export type MoveRefusalCode =
  'cross-area-move' | 'unknown-mount' | 'published-passage';

/** Recoverable, known-no-effect: the provider was never called, or an earlier passage was targeted. */
export class MoveRefusal extends FilesystemError {
  constructor(code: MoveRefusalCode, path: string) {
    super(code, code, path);
    this.name = 'MoveRefusal';
  }
}

/** `move_file`: one mount only; the owning area's provider does the move (about 25 lines of glue). */
export async function moveFile(
  filesystemFor: (area: WorkingArea) => Pick<WorkspaceFilesystem, 'moveFile'>,
  from: string,
  to: string,
): Promise<{ readonly from: string; readonly to: string }> {
  const source = splitMountPath(from);
  const target = splitMountPath(to);
  if (source === undefined) {
    throw new MoveRefusal('unknown-mount', from);
  }
  if (target === undefined) {
    throw new MoveRefusal('unknown-mount', to);
  }
  if (source.area !== target.area) {
    throw new MoveRefusal('cross-area-move', to);
  }
  await filesystemFor(source.area).moveFile(source.rest, target.rest);
  return { from, to };
}

/**
 * The subset of `documentIds` that is the passage of an earlier publication of the story
 * (`story_publication_document.role = 'passage'`, R1-12): immutable once published.
 */
export async function publishedPassageIds(
  tx: Tx,
  storyId: string,
  documentIds: readonly string[],
): Promise<Set<string>> {
  if (documentIds.length === 0) {
    return new Set();
  }
  const { rows } = await tx.execute<{ document_id: string }>(sql`
    select distinct d.document_id
    from story_publication_document d
    join story_publication p on p.id = d.publication_id
    where p.story_id = ${storyId} and d.role = 'passage'
      and d.document_id = any(${sql.param([...documentIds])}::uuid[])`);
  return new Set(rows.map((r) => r.document_id));
}

/** The working provider's guard: write, move and delete of an earlier passage are `published-passage`. */
export async function refuseIfPublishedPassage(
  tx: Tx,
  storyId: string,
  documentId: string,
  path: string,
): Promise<void> {
  if ((await publishedPassageIds(tx, storyId, [documentId])).size > 0) {
    throw new MoveRefusal('published-passage', path);
  }
}
