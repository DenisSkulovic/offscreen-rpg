import { sql } from 'drizzle-orm';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { Db, Tx } from '@offscreen/db';

/** SP-196: a workspace holds at most 512 files and 8 MiB per file. */
export const MAX_WORKSPACE_FILES = 512;
export const MAX_WORKSPACE_FILE_BYTES = 8 * 1024 * 1024;

/** A change the workspace refuses; `code` is the refusal the tool reports. */
export class WorkspaceRefusal extends Error {
  constructor(
    readonly code:
      'workspace-closed' | 'too-many-files' | 'file-too-large' | 'unsupported',
  ) {
    super(code);
    this.name = 'WorkspaceRefusal';
  }
}

/** SP-57: what to do about each refusal of the workspace. */
const WHAT_TO_DO = {
  'workspace-closed': undefined,
  'too-many-files':
    'The workspace holds no more files; change or delete one instead of adding one.',
  'file-too-large':
    'The file would be too large; keep less in it, or split it into several files.',
  unsupported:
    'The workspace cannot do that. delete takes one file, and a directory goes away with its last file; change files with write_file, edit_file, move_file or delete.',
} as const;

/** The host's refusals of this filesystem, for `workspaceToolBindings`' `refusalOf`. */
export function workspaceRefusalOf(
  error: unknown,
): LocalToolRefusal | undefined {
  if (!(error instanceof WorkspaceRefusal)) {
    return undefined;
  }
  return new LocalToolRefusal(
    error.code === 'workspace-closed' ? 'failed' : 'recoverable',
    error.code,
    WHAT_TO_DO[error.code],
  );
}

export interface CurrentFile {
  readonly path: string;
  readonly revision: number;
  readonly textId: string;
  readonly byteLength: number;
  readonly createdAt: Date;
}

/** A path in the workspace's own form: no leading or trailing slash, and `.` (the root) is empty. */
export const normalize = (path: string): string =>
  path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');

/** The live files of the step: each path's highest revision, unless it is a deletion. */
export async function liveFiles(
  db: Db | Tx,
  stepId: string,
): Promise<CurrentFile[]> {
  const { rows } = await db.execute<{
    path: string;
    revision: number;
    text_id: string;
    byte_length: number;
    created_at: Date;
  }>(sql`
    select r.path, r.revision, r.text_id, t.byte_length, r.created_at
    from story_workspace_revision r
    join stored_text t on t.scope_id = r.story_id and t.id = r.text_id
    where r.step_id = ${stepId} and not r.deleted
      and r.revision = (select max(m.revision) from story_workspace_revision m
                        where m.step_id = r.step_id and m.path = r.path)
    order by r.path`);
  return rows.map((r) => ({
    path: r.path,
    revision: r.revision,
    textId: r.text_id,
    byteLength: r.byte_length,
    createdAt: new Date(r.created_at),
  }));
}
