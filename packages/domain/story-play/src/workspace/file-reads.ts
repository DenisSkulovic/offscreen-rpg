import {
  FileNotFoundError,
  IsDirectoryError,
  type FileEntry,
  type FileStat,
  type WorkspaceFilesystem,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { readStoryTexts } from '../stored-text.js';
import { liveFiles, normalize, type CurrentFile } from './files.js';

export interface FileReads {
  find(path: string): Promise<CurrentFile | undefined>;
  textOf(file: CurrentFile): Promise<string>;
  isDirectory(path: string): Promise<boolean>;
  operations: Pick<
    WorkspaceFilesystem,
    'readFile' | 'readdir' | 'exists' | 'stat'
  >;
}

async function statOf(
  find: FileReads['find'],
  isDirectory: FileReads['isDirectory'],
  path: string,
): Promise<FileStat> {
  const file = await find(path);
  const name = normalize(path).split('/').at(-1) ?? '';
  if (file !== undefined) {
    return {
      name,
      path: file.path,
      type: 'file',
      size: file.byteLength,
      createdAt: file.createdAt,
      modifiedAt: file.createdAt,
    };
  }
  if (!(await isDirectory(path))) {
    throw new FileNotFoundError(path);
  }
  const now = new Date();
  return {
    name,
    path: normalize(path),
    type: 'directory',
    size: 0,
    createdAt: now,
    modifiedAt: now,
  };
}

async function readdirOf(
  db: Db,
  stepId: string,
  isDirectory: FileReads['isDirectory'],
  path: string,
): Promise<FileEntry[]> {
  const prefix = normalize(path);
  const below = prefix === '' ? '' : `${prefix}/`;
  const entries = new Map<string, FileEntry>();
  for (const file of await liveFiles(db, stepId)) {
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
  if (entries.size === 0 && !(await isDirectory(path))) {
    throw new FileNotFoundError(path);
  }
  return [...entries.values()];
}

/** The read side of one step's workspace: files are paths, directories are implied by them. */
export function fileReads(db: Db, storyId: string, stepId: string): FileReads {
  const find = async (path: string) =>
    (await liveFiles(db, stepId)).find((f) => f.path === normalize(path));

  const textOf = async (file: CurrentFile): Promise<string> => {
    const stored = (await readStoryTexts(db, storyId, [file.textId])).get(
      file.textId,
    );
    if (stored?.state !== 'present') {
      throw new FileNotFoundError(file.path);
    }
    return stored.text;
  };

  const isDirectory = async (path: string): Promise<boolean> => {
    const prefix = normalize(path);
    return (
      prefix === '' ||
      (await liveFiles(db, stepId)).some((f) => f.path.startsWith(`${prefix}/`))
    );
  };

  const operations: FileReads['operations'] = {
    async readFile(path) {
      const file = await find(path);
      if (file === undefined) {
        if (await isDirectory(path)) {
          throw new IsDirectoryError(path);
        }
        throw new FileNotFoundError(path);
      }
      return textOf(file);
    },

    readdir: (path) => readdirOf(db, stepId, isDirectory, path),

    async exists(path) {
      return (await find(path)) !== undefined || (await isDirectory(path));
    },

    stat: (path) => statOf(find, isDirectory, path),
  };
  return { find, textOf, isDirectory, operations };
}
