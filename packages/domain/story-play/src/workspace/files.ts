import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { CurrentFile } from '../writing/turn/workspace/workspace.types.js';
import { normalize } from '../writing/turn/workspace/workspace.rules.js';

export { WorkspaceRefusal } from '../writing/turn/workspace/workspace.errors.js';
export {
  MAX_WORKSPACE_FILE_BYTES,
  MAX_WORKSPACE_FILES,
  workspaceRefusalOf,
} from '../writing/turn/workspace/workspace.rules.js';
export { normalize, type CurrentFile };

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
