import {
  FilesystemError,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import type { WorkingArea } from './views.js';

/** Writer mission mounts of the working areas (WSP E2 §4). */
export const MOUNT_AREAS = Object.freeze({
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
  if (match === null) return undefined;
  return {
    area: MOUNT_AREAS[match[1] as keyof typeof MOUNT_AREAS],
    rest: match[2] ?? '',
  };
}

export type MoveRefusalCode = 'cross-area-move' | 'unknown-mount';

/** Recoverable, known-no-effect: the provider was never called. */
export class MoveRefusal extends FilesystemError {
  constructor(code: MoveRefusalCode, path: string) {
    super(code, code, path);
    this.name = 'MoveRefusal';
  }
}

/** `move_file`: one mount only; the owning area's provider does the move (about 25 lines of glue). */
export async function moveFile(
  filesystemFor: (area: WorkingArea) => WorkspaceFilesystem,
  from: string,
  to: string,
): Promise<{ readonly from: string; readonly to: string }> {
  const source = splitMountPath(from);
  const target = splitMountPath(to);
  if (source === undefined) throw new MoveRefusal('unknown-mount', from);
  if (target === undefined) throw new MoveRefusal('unknown-mount', to);
  if (source.area !== target.area) throw new MoveRefusal('cross-area-move', to);
  await filesystemFor(source.area).moveFile(source.rest, target.rest);
  return { from, to };
}
