import type {
  AnyWorkspace,
  createWorkspaceTools,
} from '@mastra/core/workspace';
import type { LocalToolRefusal } from './invocation.errors.js';
import type { ObserveEffect } from './invocation.types.js';
import type { FILE_TOOLS } from './pinned-workspace.rules.js';

/** The exact pinned tool version; part of the effect-intent digest. */
export const MASTRA_TOOL_VERSION = '@mastra/core@1.82.0';

export interface WorkspaceToolPolicy {
  maxInputBytes?: number;
  maxOutputBytes?: number;
}

type ReadTracker = NonNullable<
  NonNullable<Parameters<typeof createWorkspaceTools>[1]>['readTracker']
>;

export type WorkspaceFileToolName = keyof typeof FILE_TOOLS;
export type BoundFileToolName = WorkspaceFileToolName | 'move_file';

/** The host's classification of its own provider errors; undefined means the error is not a refusal. */
export type RefusalOf = (error: unknown) => LocalToolRefusal | undefined;

export interface WorkspaceToolOptions {
  readTracker: ReadTracker;
  /** Per-invocation workspace; `observe` reports the provider's effect facts for this call. */
  resolveWorkspace: (call: {
    effectKey: string;
    toolName: string;
    intentSha256: string;
    observe: ObserveEffect;
  }) => AnyWorkspace | Promise<AnyWorkspace>;
  tools?: Partial<Record<BoundFileToolName, WorkspaceToolPolicy>>;
  refusalOf?: RefusalOf;
}

/** The per-call workspace of a file tool and the host's refusal mapping. */
export interface ToolProvider {
  workspaceFor: (
    call: { effectKey: string; intentSha256: string; observe: ObserveEffect },
    calls: { track(workspace: AnyWorkspace): AnyWorkspace },
  ) => Promise<AnyWorkspace>;
  refusalOf?: RefusalOf | undefined;
}
