import {
  DirectoryNotFoundError,
  FileNotFoundError,
  PermissionError,
  type FileEntry,
  type FileStat,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';

/** One active draft (`released_at_sequence IS NULL`) with its exact text. */
export interface DraftFile {
  readonly id: string;
  readonly digest: string;
  readonly createdAtSequence: number;
  readonly path: string;
  readonly text: string;
  readonly createdAt: Date;
}

export interface DraftsFilesystemOptions {
  /** Runs the read fence, then loads the active drafts; a throw refuses the read. */
  readonly load: () => Promise<readonly DraftFile[]>;
  /** Told which draft `readFile` returned. */
  readonly onRead?: (draft: DraftFile) => void;
}

const norm = (p: string): string => p.replace(/^\/+/, '').replace(/\/+$/, '');
const baseName = (p: string): string => p.split('/').pop() ?? p;
const refuse =
  (operation: string) =>
  (path?: string): Promise<never> =>
    Promise.reject(new PermissionError(path ?? '/', operation));

/** Read-only Mastra filesystem over the active drafts (WVW-08 `/drafts`). */
export function draftsFilesystem(
  options: DraftsFilesystemOptions,
): WorkspaceFilesystem {
  const find = async (path: string): Promise<DraftFile> => {
    const wanted = norm(path);
    const draft = (await options.load()).find((d) => d.path === wanted);
    if (draft === undefined) {
      throw new FileNotFoundError(path);
    }
    return draft;
  };
  const fs = {
    id: 'story-play-drafts',
    name: 'DraftsFilesystem',
    provider: 'story-play',
    status: 'ready',
    readOnly: true,
    init: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    isReady: () => Promise.resolve(true),
    getInfo: () =>
      Promise.resolve({
        id: 'story-play-drafts',
        name: 'drafts',
        provider: 'story-play',
        status: 'ready',
      }),
    async readFile(path: string) {
      const draft = await find(path);
      options.onRead?.(draft);
      return draft.text;
    },
    writeFile: refuse('write'),
    appendFile: refuse('append'),
    deleteFile: refuse('delete'),
    copyFile: refuse('copy'),
    moveFile: refuse('move'),
    mkdir: refuse('mkdir'),
    rmdir: refuse('rmdir'),
    async readdir(path: string): Promise<FileEntry[]> {
      const prefix = norm(path) === '' ? '' : `${norm(path)}/`;
      const entries = new Map<string, FileEntry>();
      for (const d of await options.load()) {
        if (!d.path.startsWith(prefix)) {
          continue;
        }
        const rest = d.path.slice(prefix.length);
        const slash = rest.indexOf('/');
        const name = slash < 0 ? rest : rest.slice(0, slash);
        entries.set(
          name,
          slash < 0
            ? { name, type: 'file', size: Buffer.byteLength(d.text) }
            : { name, type: 'directory' },
        );
      }
      if (entries.size === 0 && prefix !== '') {
        throw new DirectoryNotFoundError(path);
      }
      return [...entries.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    async exists(path: string) {
      const p = norm(path);
      if (p === '') {
        return true;
      }
      return (await options.load()).some(
        (d) => d.path === p || d.path.startsWith(`${p}/`),
      );
    },
    async stat(path: string): Promise<FileStat> {
      const p = norm(path);
      if (p === '') {
        return {
          name: '',
          path: '/',
          type: 'directory',
          size: 0,
          createdAt: new Date(0),
          modifiedAt: new Date(0),
        };
      }
      const drafts = await options.load();
      const file = drafts.find((d) => d.path === p);
      if (file !== undefined) {
        return {
          name: baseName(p),
          path: `/${p}`,
          type: 'file',
          size: Buffer.byteLength(file.text),
          createdAt: file.createdAt,
          modifiedAt: file.createdAt,
        };
      }
      if (drafts.some((d) => d.path.startsWith(`${p}/`))) {
        return {
          name: baseName(p),
          path: `/${p}`,
          type: 'directory',
          size: 0,
          createdAt: new Date(0),
          modifiedAt: new Date(0),
        };
      }
      throw new FileNotFoundError(path);
    },
  };
  return fs as unknown as WorkspaceFilesystem;
}
