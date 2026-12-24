// The bound file tools over one memory filesystem, and a workspace holding one pinned skill.
import { createHash } from 'node:crypto';
import { InMemoryBlobStore } from '@mastra/core/storage';
import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import { InvocationSettlementService } from '../../src/tools/invocation-settlement.service.js';
import { LocalToolRefusal } from '../../src/tools/invocation.errors.js';
import type {
  LocalToolBinding,
  ObserveEffect,
} from '../../src/tools/invocation.types.js';
import { WorkspaceToolService } from '../../src/tools/workspace-tool.service.js';
import type {
  RefusalOf,
  WorkspaceToolOptions,
} from '../../src/tools/workspace-tool.types.js';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
  type Hooks,
} from './memory-filesystem.js';

// Errors of a host's own provider, unknown to Agents; the host classifies them through its mapping.
export class HostDeniedError extends Error {}
export class HostBusyError extends Error {}
export class HostCorruptError extends Error {}
export const hostRefusalOf: RefusalOf = (error) => {
  if (error instanceof HostDeniedError) {
    return new LocalToolRefusal('denied', 'authority-denied');
  }
  if (error instanceof HostBusyError) {
    return new LocalToolRefusal('recoverable', 'busy');
  }
  if (error instanceof HostCorruptError) {
    return new LocalToolRefusal('failed', 'corrupt');
  }
  return undefined;
};

export type ResolveCall = Parameters<
  WorkspaceToolOptions['resolveWorkspace']
>[0];

export function byName(
  bindings: readonly LocalToolBinding[],
): (name: string) => LocalToolBinding {
  return (name) => {
    const found = bindings.find((binding) => binding.name === name);
    if (found === undefined) {
      throw new Error(`not bound: ${name}`);
    }
    return found;
  };
}

/** One workspace over a memory filesystem that reports facts to the current call's observer from inside its write path. */
export async function harness(
  options: Readonly<{
    files?: Readonly<Record<string, string>>;
    hooks?: Hooks;
    tools?: WorkspaceToolOptions['tools'];
    /** Given as `undefined`, the tools are bound without a host mapping. */
    refusalOf?: RefusalOf | undefined;
  }> = {},
) {
  const { files = {}, hooks = {}, tools } = options;
  const refusalOf = 'refusalOf' in options ? options.refusalOf : hostRefusalOf;
  let current: ObserveEffect | undefined;
  const shared = createMemoryFilesystem({ files, hooks, sink: () => current });
  const calls: ResolveCall[] = [];
  const workspace = createWorkspace(shared.fs);
  const bindings = await new WorkspaceToolService(
    new InvocationSettlementService(),
  ).bindFileTools(workspace, {
    readTracker: createReadTracker(),
    ...(tools === undefined ? {} : { tools }),
    ...(refusalOf === undefined ? {} : { refusalOf }),
    resolveWorkspace: (call) => {
      calls.push(call);
      current = call.observe;
      return workspace;
    },
  });
  return {
    bindings,
    by: byName(bindings),
    calls,
    store: shared.store,
    fs: shared.fs,
  };
}

export const sha = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

export async function skillWorkspace() {
  const blobs = new InMemoryBlobStore();
  await blobs.init();
  const put = async (path: string, content: string) => {
    const hash = sha(content);
    await blobs.put({
      hash,
      content,
      size: Buffer.byteLength(content),
      createdAt: new Date(0),
    });
    const entry = { blobHash: hash, size: Buffer.byteLength(content) };
    return [path, entry] as const;
  };
  const skillMd =
    '---\nname: evidence-review\ndescription: Review evidence carefully.\n---\n# Evidence review\nPinned instruction body.\n';
  const entries = Object.fromEntries([
    await put('SKILL.md', skillMd),
    await put('references/checklist.md', 'line one\nline two\n'),
    await put('scripts/run.sh', '#!/bin/sh\necho ran\n'),
  ]);
  const source = new CompositeVersionedSkillSource(
    [
      {
        dirName: 'evidence-review',
        tree: { entries },
        versionCreatedAt: new Date(0),
      },
    ],
    blobs,
  );
  return createWorkspace(createMemoryFilesystem().fs, {
    skills: ['/'],
    skillSource: source,
  });
}
