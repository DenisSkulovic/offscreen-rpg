// In-memory Mastra WorkspaceFilesystem with an effect-observing provider hook, plus a minimal read tracker.
import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  PermissionError,
  StaleFileError,
  Workspace,
} from '@mastra/core/workspace';
import { WORKSPACE_TOOLS_CONFIG } from '../../../dist/composition/index.js';

const norm = (path) =>
  `/${path}`.replace(/\/+/g, '/').replace(/^\/(\.\/)?/, '/');

/**
 * hooks: {beforeWrite(), afterWrite(path), throwAfterCommit, throwBeforeObserve}. `sink` returns the current call's
 * effect sink; the provider reports facts only from inside its own write path (never at resolve time).
 */
export function createMemoryFilesystem({
  sink = () => undefined,
  hooks = {},
  files = {},
} = {}) {
  const observe = (fact) => sink()?.(fact);
  const store = new Map(
    Object.entries(files).map(([p, c]) => [
      norm(p),
      { content: c, modifiedAt: new Date(1000) },
    ]),
  );
  let clock = 2000;
  const stat = async (path) => {
    const key = norm(path);
    const entry = store.get(key);
    if (!entry) throw new FileNotFoundError(path);
    return {
      name: key.split('/').pop(),
      path: key,
      type: 'file',
      size: entry.content.length,
      createdAt: entry.modifiedAt,
      modifiedAt: entry.modifiedAt,
    };
  };
  const guardWrite = (path) => {
    if (hooks.denyPath === path) {
      observe({ kind: 'known-no-effect' });
      throw new PermissionError(path, 'write');
    }
  };
  const fs = {
    id: 'mem',
    name: 'MemoryFilesystem',
    provider: 'memory',
    status: 'ready',
    readOnly: false,
    async init() {
      void 0;
    },
    async destroy() {
      void 0;
    },
    async isReady() {
      return true;
    },
    async getInfo() {
      return { id: 'mem', name: 'mem', provider: 'memory', status: 'ready' };
    },
    async readFile(path) {
      const entry = store.get(norm(path));
      if (!entry) throw new FileNotFoundError(path);
      return entry.content;
    },
    async writeFile(path, content, options = {}) {
      guardWrite(path);
      if (hooks.refuseWith) {
        observe({ kind: 'known-no-effect' });
        throw hooks.refuseWith();
      } // provider-proven refusal
      const key = norm(path);
      const existing = store.get(key);
      if (existing && options.overwrite === false) {
        observe({ kind: 'known-no-effect' });
        throw new FileExistsError(path);
      }
      if (
        existing &&
        options.expectedMtime &&
        existing.modifiedAt.getTime() !== options.expectedMtime.getTime()
      ) {
        observe({ kind: 'known-no-effect' });
        throw new StaleFileError(
          path,
          options.expectedMtime,
          existing.modifiedAt,
        );
      }
      await hooks.beforeWrite?.();
      clock += 1;
      store.set(key, { content: String(content), modifiedAt: new Date(clock) });
      if (hooks.throwBeforeObserve) throw new Error('commit-ack-lost'); // committed, but no fact was reported
      if (!hooks.silent)
        observe({
          kind: 'known-applied',
          receiptRef: `receipt:${key}:${clock}`,
        });
      await hooks.afterWrite?.(path);
      if (hooks.throwAfterCommit) throw new Error('ack-lost');
    },
    async appendFile() {
      throw new Error('unsupported');
    },
    async deleteFile(path) {
      guardWrite(path);
      if (!store.delete(norm(path))) {
        observe({ kind: 'known-no-effect' });
        throw new FileNotFoundError(path);
      }
      observe({ kind: 'known-applied', receiptRef: `receipt:delete:${path}` });
    },
    async copyFile() {
      throw new Error('unsupported');
    },
    async moveFile(src, dest, options = {}) {
      guardWrite(dest);
      const from = store.get(norm(src));
      if (!from) {
        observe({ kind: 'known-no-effect' });
        throw new FileNotFoundError(src);
      }
      if (store.has(norm(dest)) && options.overwrite !== true) {
        observe({ kind: 'known-no-effect' });
        throw new FileExistsError(dest);
      }
      store.delete(norm(src));
      clock += 1;
      store.set(norm(dest), { ...from, modifiedAt: new Date(clock) });
      observe({
        kind: 'known-applied',
        receiptRef: `receipt:move:${norm(src)}:${norm(dest)}`,
      });
    },
    async mkdir() {
      void 0;
    },
    async rmdir() {
      void 0;
    },
    async readdir(path) {
      const prefix = norm(path).replace(/\/$/, '') + '/';
      const entries = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((k) => ({
          name: k.slice(prefix.length),
          type: 'file',
          size: store.get(k).content.length,
        }));
      if (entries.length === 0 && norm(path) !== '/')
        throw new DirectoryNotFoundError(path);
      return entries;
    },
    async exists(path) {
      return store.has(norm(path)) || norm(path) === '/';
    },
    async stat(path) {
      if (norm(path) === '/')
        return {
          name: '',
          path: '/',
          type: 'directory',
          size: 0,
          createdAt: new Date(0),
          modifiedAt: new Date(0),
        };
      return stat(path);
    },
  };
  return { fs, store };
}

export function createReadTracker() {
  const records = new Map();
  return {
    records,
    recordRead(path, modifiedAt, scope) {
      records.set(path, {
        path,
        readAt: new Date(),
        modifiedAtRead: modifiedAt,
        scope,
      });
    },
    getReadRecord(path) {
      return records.get(path);
    },
    needsReRead(path, current, scope) {
      const r = records.get(path);
      if (!r) return { needsReRead: true, reason: 'not read' };
      if (r.scope !== scope || r.modifiedAtRead.getTime() !== current.getTime())
        return { needsReRead: true, reason: 'changed' };
      return { needsReRead: false };
    },
    clearReadRecord(path) {
      records.delete(path);
    },
    clear() {
      records.clear();
    },
  };
}

export const createWorkspace = (filesystem, extra = {}) =>
  new Workspace({ filesystem, tools: WORKSPACE_TOOLS_CONFIG, ...extra });
