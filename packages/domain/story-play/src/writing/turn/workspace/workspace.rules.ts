import { LocalToolRefusal } from '@offscreen/agents/composition';
import { WorkspaceRefusal } from './workspace.errors.js';
import type { Change, CurrentFile } from './workspace.types.js';

/** SP-196: a workspace holds at most 512 files and 8 MiB per file. */
export const MAX_WORKSPACE_FILES = 512;
export const MAX_WORKSPACE_FILE_BYTES = 8 * 1024 * 1024;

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

/** The host's refusals of this filesystem, for `bindFileTools`' `refusalOf`. */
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

/** Every filesystem operation the workspace does not serve. */
export const rejectUnsupported = (): Promise<never> =>
  Promise.reject(new WorkspaceRefusal('unsupported'));

/** A path in the workspace's own form: no leading or trailing slash, and `.` (the root) is empty. */
export const normalize = (path: string): string =>
  path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');

/** Directories are implied by paths: the root, and every folder above a file. */
export function hasDirectory(
  files: readonly Pick<CurrentFile, 'path'>[],
  path: string,
): boolean {
  const prefix = normalize(path);
  return prefix === '' || files.some((f) => f.path.startsWith(`${prefix}/`));
}

/** What stands directly in a directory: its files and the folders its files imply. */
export function listEntries(
  files: readonly Pick<CurrentFile, 'path' | 'byteLength'>[],
  path: string,
) {
  const prefix = normalize(path);
  const below = prefix === '' ? '' : `${prefix}/`;
  const entries = new Map<
    string,
    | { name: string; type: 'file'; size: number }
    | { name: string; type: 'directory' }
  >();
  for (const file of files) {
    if (!file.path.startsWith(below)) {
      continue;
    }
    const [head, ...tail] = file.path.slice(below.length).split('/');
    if (head === undefined) {
      continue;
    }
    entries.set(
      head,
      tail.length === 0
        ? { name: head, type: 'file', size: file.byteLength }
        : { name: head, type: 'directory' },
    );
  }
  return [...entries.values()];
}

/** How many files the workspace would hold once the changes are made. */
export function countAfter(
  files: readonly Pick<CurrentFile, 'path'>[],
  changes: readonly Change[],
): number {
  const paths = new Set(files.map((f) => f.path));
  for (const change of changes) {
    if (change.text === undefined) {
      paths.delete(change.path);
    } else {
      paths.add(change.path);
    }
  }
  return paths.size;
}
