// In-memory Mastra WorkspaceFilesystem with an effect-observing provider hook, plus a minimal read tracker.
import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  PermissionError,
  StaleFileError,
  Workspace,
  type FileEntry,
  type FileStat,
  type WorkspaceConfig,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { WORKSPACE_TOOLS_CONFIG } from '../../src/tools/pinned-workspace.rules.js';
import type {
  EffectFact,
  ObserveEffect,
} from '../../src/tools/invocation.types.js';
import type { WorkspaceToolOptions } from '../../src/tools/workspace-tool.types.js';

const norm = (path: string): string =>
  `/${path}`.replace(/\/+/g, '/').replace(/^\/(\.\/)?/, '/');

export type Hooks = Readonly<{
  beforeWrite?: () => void;
  afterWrite?: (path: string) => void;
  refuseWith?: () => Error;
  throwBeforeObserve?: boolean;
  throwAfterCommit?: boolean;
  silent?: boolean;
  denyPath?: string;
}>;

/**
 * `sink` returns the current call's effect sink; the provider reports facts only from inside its
 * own write path (never at resolve time).
 */
export function createMemoryFilesystem({
  sink = () => undefined,
  hooks = {},
  files = {},
}: Readonly<{
  sink?: () => ObserveEffect | undefined;
  hooks?: Hooks;
  files?: Readonly<Record<string, string>>;
}> = {}) {
  const observe = (fact: EffectFact): void => sink()?.(fact);
  const store = new Map(
    Object.entries(files).map(([p, c]) => [
      norm(p),
      { content: c, modifiedAt: new Date(1000) },
    ]),
  );
  let clock = 2000;
  const directory = (): FileStat => ({
    name: '',
    path: '/',
    type: 'directory',
    size: 0,
    createdAt: new Date(0),
    modifiedAt: new Date(0),
  });
  const guardWrite = (path: string): void => {
    if (hooks.denyPath === path) {
      observe({ kind: 'known-no-effect' });
      throw new PermissionError(path, 'write');
    }
  };
  const refuse = (error: Error): never => {
    observe({ kind: 'known-no-effect' });
    throw error;
  };
  const settled = <T>(run: () => T): Promise<T> =>
    new Promise((resolve) => {
      resolve(run());
    });
  const nothing = (): Promise<void> => Promise.resolve();
  const unsupported = (): Promise<void> =>
    Promise.reject(new Error('unsupported'));
  const fs = {
    id: 'mem',
    name: 'MemoryFilesystem',
    provider: 'memory',
    status: 'ready' as const,
    readOnly: false,
    init: nothing,
    destroy: nothing,
    getInfo: () =>
      Promise.resolve({
        id: 'mem',
        name: 'mem',
        provider: 'memory',
        status: 'ready' as const,
      }),
    readFile: (path: string): Promise<string> =>
      settled(() => {
        const entry = store.get(norm(path));
        if (!entry) {
          throw new FileNotFoundError(path);
        }
        return entry.content;
      }),
    writeFile: (
      path: string,
      content: unknown,
      options: { overwrite?: boolean; expectedMtime?: Date } = {},
    ): Promise<void> =>
      settled(() => {
        guardWrite(path);
        if (hooks.refuseWith) {
          refuse(hooks.refuseWith()); // provider-proven refusal
        }
        const key = norm(path);
        const existing = store.get(key);
        if (existing && options.overwrite === false) {
          refuse(new FileExistsError(path));
        }
        if (
          existing &&
          options.expectedMtime &&
          existing.modifiedAt.getTime() !== options.expectedMtime.getTime()
        ) {
          refuse(
            new StaleFileError(
              path,
              options.expectedMtime,
              existing.modifiedAt,
            ),
          );
        }
        hooks.beforeWrite?.();
        clock += 1;
        store.set(key, {
          content: String(content),
          modifiedAt: new Date(clock),
        });
        if (hooks.throwBeforeObserve) {
          throw new Error('commit-ack-lost'); // committed, but no fact was reported
        }
        if (!hooks.silent) {
          observe({
            kind: 'known-applied',
            receiptRef: `receipt:${key}:${String(clock)}`,
          });
        }
        hooks.afterWrite?.(path);
        if (hooks.throwAfterCommit) {
          throw new Error('ack-lost');
        }
      }),
    appendFile: unsupported,
    deleteFile: (path: string): Promise<void> =>
      settled(() => {
        guardWrite(path);
        if (!store.delete(norm(path))) {
          refuse(new FileNotFoundError(path));
        }
        observe({
          kind: 'known-applied',
          receiptRef: `receipt:delete:${path}`,
        });
      }),
    copyFile: unsupported,
    moveFile: (
      src: string,
      dest: string,
      options: { overwrite?: boolean } = {},
    ): Promise<void> =>
      settled(() => {
        guardWrite(dest);
        const from = store.get(norm(src));
        if (!from) {
          return refuse(new FileNotFoundError(src));
        }
        if (store.has(norm(dest)) && options.overwrite !== true) {
          refuse(new FileExistsError(dest));
        }
        store.delete(norm(src));
        clock += 1;
        store.set(norm(dest), { ...from, modifiedAt: new Date(clock) });
        observe({
          kind: 'known-applied',
          receiptRef: `receipt:move:${norm(src)}:${norm(dest)}`,
        });
      }),
    mkdir: nothing,
    rmdir: nothing,
    readdir: (path: string): Promise<FileEntry[]> =>
      settled(() => {
        const prefix = `${norm(path).replace(/\/$/, '')}/`;
        const entries = [...store.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, v]) => ({
            name: k.slice(prefix.length),
            type: 'file' as const,
            size: v.content.length,
          }));
        if (entries.length === 0 && norm(path) !== '/') {
          throw new DirectoryNotFoundError(path);
        }
        return entries;
      }),
    exists: (path: string) =>
      Promise.resolve(store.has(norm(path)) || norm(path) === '/'),
    stat: (path: string): Promise<FileStat> =>
      settled(() => {
        const key = norm(path);
        if (key === '/') {
          return directory();
        }
        const entry = store.get(key);
        if (!entry) {
          throw new FileNotFoundError(path);
        }
        return {
          name: key.slice(key.lastIndexOf('/') + 1),
          path: key,
          type: 'file',
          size: entry.content.length,
          createdAt: entry.modifiedAt,
          modifiedAt: entry.modifiedAt,
        };
      }),
  } satisfies WorkspaceFilesystem;
  return { fs, store };
}

export function createReadTracker(): WorkspaceToolOptions['readTracker'] {
  type Tracker = WorkspaceToolOptions['readTracker'];
  type Read = NonNullable<Awaited<ReturnType<Tracker['getReadRecord']>>>;
  const records = new Map<string, Read>();
  return {
    recordRead(path, modifiedAt, scope) {
      records.set(path, {
        path,
        readAt: new Date(0),
        modifiedAtRead: modifiedAt,
        ...(scope === undefined ? {} : { scope }),
      });
    },
    getReadRecord: (path) => records.get(path),
    needsReRead(path, current, scope) {
      const r = records.get(path);
      if (!r) {
        return { needsReRead: true, reason: 'not read' };
      }
      return r.scope !== scope ||
        r.modifiedAtRead.getTime() !== current.getTime()
        ? { needsReRead: true, reason: 'changed' }
        : { needsReRead: false };
    },
    clearReadRecord(path) {
      records.delete(path);
    },
    clear() {
      records.clear();
    },
  };
}

export const createWorkspace = (
  filesystem: WorkspaceConfig['filesystem'],
  extra: Partial<WorkspaceConfig> = {},
) => new Workspace({ filesystem, tools: WORKSPACE_TOOLS_CONFIG, ...extra });
