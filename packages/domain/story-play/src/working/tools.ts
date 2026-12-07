import { createHash } from 'node:crypto';
import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  StaleFileError,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
  type ObserveEffect,
} from '@offscreen/agents/composition';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/document-collections';
import { CodecBusyError } from '@offscreen/text-versioning';
import { recordEffect, type Invocation } from '../effects/effects.js';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import type { ReadFence } from '../effects/read-fence.js';
import { CaptureRefusal } from './capture.js';
import { listChanges } from './changes.js';
import { DiscardRefusal, discardChange } from './discard.js';
import {
  ContentBusyRefusal,
  ContentCorruptRefusal,
  ContentErasedRefusal,
  InvalidWorkingPathError,
  WorkingQuotaError,
} from './filesystem.js';
import { GrepRefusal, MAX_GREP_RESULTS, type GrepOutput } from './grep.js';
import { MoveRefusal, moveFile, splitMountPath } from './move.js';
import { EffectHeldError } from './receipts.js';
import type { WorkingArea } from './views.js';

const TOOL_VERSION = '@offscreen/story-play working tools v1';

export interface WorkingToolHost {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly fence: Fence;
  readonly readFence: ReadFence;
  /** The provider of one working area, bound to this invocation's effect context. */
  readonly filesystemFor: (
    area: WorkingArea,
    invocation: Invocation,
  ) => WorkspaceFilesystem;
  /** Runs the overlay grep across the writer's mounts (WVW-08 T02 composes them). */
  readonly grep: (
    input: GrepToolInput,
    signal: AbortSignal,
    invocation: Invocation,
  ) => Promise<GrepOutput>;
}

export const grepInputSchema = z.strictObject({
  pattern: z.string().min(1).max(1000),
  path: z.string().max(1024).optional(),
  caseSensitive: z.boolean().optional(),
  contextLines: z.number().int().min(0).max(5).optional(),
  maxResults: z.number().int().min(1).max(MAX_GREP_RESULTS).optional(),
});
export type GrepToolInput = z.infer<typeof grepInputSchema>;

const grepOutputSchema = z.object({
  matches: z.array(
    z.object({
      path: z.string(),
      line: z.number(),
      column: z.number(),
      text: z.string(),
      before: z.array(z.string()).optional(),
      after: z.array(z.string()).optional(),
    }),
  ),
  incomplete: z
    .enum(['deadline', 'aborted', 'resource', 'scan-limit', 'result-limit'])
    .nullable(),
});

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** Maps a provider or operation error to the owner's refusal; `settleInvocation` trusts it only after known-no-effect. */
export function refusalOf(error: unknown): LocalToolRefusal | undefined {
  if (error instanceof AuthorityDenied)
    return new LocalToolRefusal('denied', 'authority-denied');
  // A corrupt chain fails closed: nothing is substituted and the call is not retryable.
  if (error instanceof ContentCorruptRefusal)
    return new LocalToolRefusal('failed', 'corrupt');
  const table: [new (...args: never[]) => Error, string][] = [
    [FileNotFoundError, 'file-not-found'],
    [DirectoryNotFoundError, 'directory-not-found'],
    [FileExistsError, 'file-exists'],
    [IsDirectoryError, 'is-directory'],
    [NotDirectoryError, 'not-directory'],
    [StaleFileError, 'stale-file'],
    [InvalidWorkingPathError, 'invalid-path'],
    [WorkingQuotaError, 'quota-exceeded'],
    [ContentErasedRefusal, 'content-erased'],
    [ContentBusyRefusal, 'busy'],
    // Codec saturation from reads that do not pass the working filesystem (grep, seal).
    [CodecBusyError, 'busy'],
    [EffectHeldError, 'effect-held'],
  ];
  for (const [type, code] of table)
    if (error instanceof type) return new LocalToolRefusal('recoverable', code);
  if (
    error instanceof MoveRefusal ||
    error instanceof DiscardRefusal ||
    error instanceof GrepRefusal
  )
    return new LocalToolRefusal('recoverable', error.code ?? 'refused');
  if (error instanceof CaptureRefusal)
    return new LocalToolRefusal('recoverable', error.code);
  return undefined;
}

async function refusing<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw refusalOf(error) ?? error;
  }
}

/** Every effect row is keyed by the call's effect key; a missing one is a binding defect, never `''`. */
const requireEffectKey = (effectKey: string | undefined): string => {
  if (effectKey === undefined || effectKey.length === 0)
    throw new RangeError('effectKey must not be empty');
  return effectKey;
};

const invocationOf = (
  toolName: string,
  input: unknown,
  effectKey: string,
  observe: ObserveEffect,
): Invocation => ({
  effectKey,
  intentSha256: sha256(`${toolName}\n${JSON.stringify(input)}`),
  toolName,
  toolVersion: TOOL_VERSION,
  observe: (o) => {
    if (o.kind === 'known-applied')
      observe({ kind: 'known-applied', receiptRef: effectKey });
    else if (o.kind === 'known-no-effect') observe({ kind: 'known-no-effect' });
  },
});

const changeSchema = z.object({
  kind: z.enum(['added', 'modified', 'moved', 'removed', 'scratch']),
  path: z.string().nullable(),
  basePath: z.string().nullable(),
  revision: z.number(),
});

/** `move_file`, `list_changes`, `discard_change` and `grep`, bound as strict local tools (R1-6). */
export function bindWorkingTools(host: WorkingToolHost): LocalToolBinding[] {
  const move = bindLocalTool(
    {
      name: 'move_file',
      description:
        'Move a file inside one area (/story or /scratch); a move across areas is refused.',
      kind: 'write',
      inputSchema: z.strictObject({
        from: z.string().max(1100),
        to: z.string().max(1100),
      }),
      outputSchema: z.object({ from: z.string(), to: z.string() }),
      maxInputBytes: 4096,
    },
    (input, _signal, observe, context) =>
      refusing(() => {
        const invocation = invocationOf(
          'move_file',
          input,
          requireEffectKey(context?.effectKey),
          observe,
        );
        // A refusal before the provider is known-no-effect by construction.
        return moveFile(
          (area) => host.filesystemFor(area, invocation),
          input.from,
          input.to,
        ).catch((error: unknown) => {
          if (error instanceof MoveRefusal)
            invocation.observe({ kind: 'known-no-effect', reason: error.name });
          throw error;
        });
      }),
  );

  const list = bindLocalTool(
    {
      name: 'list_changes',
      description:
        'List added, modified, moved and removed story files and scratch files.',
      kind: 'read',
      inputSchema: z.strictObject({}),
      outputSchema: z.object({ changes: z.array(changeSchema) }),
      maxOutputBytes: 128 * 1024,
    },
    (input, _signal, observe, context) =>
      refusing(async () => {
        const invocation = invocationOf(
          'list_changes',
          input,
          requireEffectKey(context?.effectKey),
          observe,
        );
        const changes = await host.db.transaction(async (tx) => {
          await host.readFence(tx);
          return listChanges(tx, host.setId);
        });
        await host.db.transaction(async (tx) => {
          await lockContentScopeShared(tx, host.storyId);
          const grant = await host.fence(tx);
          await recordEffect(tx, {
            attemptId: grant.attemptId,
            invocation,
            status: 'ok',
          });
        });
        const mount = (c: (typeof changes)[number], p: string | null) =>
          p === null
            ? null
            : `${c.kind === 'scratch' ? '/scratch' : '/story'}/${p}`;
        return {
          changes: changes.map((c) => ({
            kind: c.kind,
            path: mount(c, c.path),
            basePath: mount(c, c.basePath),
            revision: c.revision,
          })),
        };
      }),
  );

  const discard = bindLocalTool(
    {
      name: 'discard_change',
      description:
        'Discard a change: give `path` for a live file or `removed` (its base path) for a deleted base file.',
      kind: 'write',
      inputSchema: z.strictObject({
        path: z.string().max(1100).optional(),
        removed: z.string().max(1100).optional(),
      }),
      outputSchema: z.object({ discarded: z.string() }),
      maxInputBytes: 4096,
    },
    (input, _signal, observe, context) =>
      refusing(async () => {
        const invocation = invocationOf(
          'discard_change',
          input,
          requireEffectKey(context?.effectKey),
          observe,
        );
        if ((input.path === undefined) === (input.removed === undefined)) {
          invocation.observe({
            kind: 'known-no-effect',
            reason: 'invalid-selection',
          });
          throw new LocalToolRefusal('recoverable', 'invalid-selection');
        }
        const shown = (input.path ?? input.removed) as string;
        const mount = splitMountPath(shown);
        if (mount === undefined) {
          invocation.observe({
            kind: 'known-no-effect',
            reason: 'unknown-mount',
          });
          throw new LocalToolRefusal('recoverable', 'unknown-mount');
        }
        const selection =
          input.removed === undefined
            ? { path: mount.rest }
            : { removed: mount.rest };
        await discardChange(
          {
            db: host.db,
            storyId: host.storyId,
            setId: host.setId,
            area: mount.area,
            fence: host.fence,
            invocation,
          },
          selection,
        );
        return { discarded: shown };
      }),
  );

  const grep = bindLocalTool(
    {
      name: 'grep',
      description:
        'Search file contents with a regular expression. The result says when the search was incomplete.',
      kind: 'read',
      inputSchema: grepInputSchema,
      outputSchema: grepOutputSchema,
      maxInputBytes: 4096,
      maxOutputBytes: 64 * 1024,
    },
    (input, signal, observe, context) =>
      refusing(() =>
        host.grep(
          input,
          signal,
          invocationOf(
            'grep',
            input,
            requireEffectKey(context?.effectKey),
            observe,
          ),
        ),
      ),
  );

  return [move, list, discard, grep];
}
