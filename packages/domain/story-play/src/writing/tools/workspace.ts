import { createHash } from 'node:crypto';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
  type ObserveEffect,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import {
  recordRefusedMutation,
  type Invocation,
} from '../tool-effects/records.js';
import { refuseRead, settleRead } from '../tool-effects/settle-read.js';
import type { Fence } from '../attempts/fence.js';
import type { ReadFence } from '../attempts/read-fence.js';
import { listChanges, type Change } from '../../workspace/changes.js';
import { discardChange } from '../../workspace/discard.js';
import {
  GREP_TOOL_OUTPUT_BYTES,
  grepOutputSchema,
  MAX_GREP_RESULTS,
  type GrepOutput,
} from '../retrieval/grep.js';
import { MoveRefusal, moveFile, splitMountPath } from '../../workspace/move.js';
import { refusalOf } from './refusals.js';
import type { WorkingArea } from '../../workspace/views.js';

export { refusalOf };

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

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

export async function refusing<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw refusalOf(error) ?? error;
  }
}

/** Every effect row is keyed by the call's effect key; a missing one is a binding defect, never `''`. */
export const requireEffectKey = (effectKey: string | undefined): string => {
  if (effectKey === undefined || effectKey.length === 0) {
    throw new RangeError('effectKey must not be empty');
  }
  return effectKey;
};

export const invocationOf = (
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
    if (o.kind === 'known-applied') {
      observe({ kind: 'known-applied', receiptRef: effectKey });
    } else if (o.kind === 'known-no-effect') {
      observe({ kind: 'known-no-effect' });
    }
  },
});

const changeSchema = z.object({
  kind: z.enum(['added', 'modified', 'moved', 'removed', 'scratch']),
  path: z.string().nullable(),
  basePath: z.string().nullable(),
  revision: z.number(),
});

const changeListSchema = z.object({ changes: z.array(changeSchema) });
type ChangeList = z.infer<typeof changeListSchema>;
const CHANGE_LIST_BYTES = 128 * 1024;

const mounted = (c: Change, path: string | null): string | null =>
  path === null
    ? null
    : `${c.kind === 'scratch' ? '/scratch' : '/story'}/${path}`;

/** The change list, settled as one read effect before it is returned. It serves no body. */
async function settledChanges(
  host: WorkingToolHost,
  effect: Parameters<typeof refuseRead>[0],
): Promise<ChangeList> {
  let changes: Change[];
  try {
    changes = await host.db.transaction(async (tx) => {
      await host.readFence(tx);
      return listChanges(tx, host.setId);
    });
  } catch (error) {
    return refuseRead(effect, error);
  }
  return settleRead<ChangeList>(
    effect,
    { schema: changeListSchema, maxBytes: CHANGE_LIST_BYTES },
    {
      output: {
        changes: changes.map((c) => ({
          kind: c.kind,
          path: mounted(c, c.path),
          basePath: mounted(c, c.basePath),
          revision: c.revision,
        })),
      },
      served: [],
      sources: [],
    },
    { changes: [] },
  );
}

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
        ).catch(async (error: unknown) => {
          if (error instanceof MoveRefusal) {
            invocation.observe({ kind: 'known-no-effect', reason: error.name });
            await recordRefusedMutation(host, invocation, 'recoverable');
          }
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
      outputSchema: changeListSchema,
      maxOutputBytes: CHANGE_LIST_BYTES,
    },
    (input, signal, observe, context) =>
      refusing(() =>
        settledChanges(host, {
          db: host.db,
          storyId: host.storyId,
          fence: host.fence,
          signal,
          invocation: invocationOf(
            'list_changes',
            input,
            requireEffectKey(context?.effectKey),
            observe,
          ),
        }),
      ),
  );

  /** A refusal decided before the working operation: known-no-effect, recorded without a receipt. */
  const refuseUnapplied = async (
    invocation: Invocation,
    code: string,
  ): Promise<never> => {
    invocation.observe({ kind: 'known-no-effect', reason: code });
    await recordRefusedMutation(host, invocation, 'recoverable');
    throw new LocalToolRefusal('recoverable', code);
  };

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
          return refuseUnapplied(invocation, 'invalid-selection');
        }
        const shown = (input.path ?? input.removed) as string;
        const mount = splitMountPath(shown);
        if (mount === undefined) {
          return refuseUnapplied(invocation, 'unknown-mount');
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
      maxOutputBytes: GREP_TOOL_OUTPUT_BYTES,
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
