import {
  PermissionError,
  type FilesystemInfo,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import type { Fence } from '../writing/attempts/fence.js';
import type { ReadFence } from '../writing/attempts/read-fence.js';
import {
  recordRefusedMutation,
  type Disclosure,
  type Invocation,
} from '../writing/tool-effects/records.js';
import { workingEdits } from './edit-files.js';
import { ContentCorruptRefusal, type Refusal } from './file-errors.js';
import { workingReads } from './read-files.js';
import { EffectHeldError } from './receipts.js';
import type { WorkingArea } from './views.js';

export interface WorkingFilesystemOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly area: WorkingArea;
  readonly fence: Fence;
  readonly readFence: ReadFence;
  readonly invocation: Invocation;
  /** Reads a base document's body by its collection digest (wired by the composition; candidate only). */
  readonly readBase?: (tx: Tx, digest: string) => Promise<string>;
  /** `working:<area>` by default; the observation scope of this mount's served revisions. */
  readonly scope?: string;
  /** One read operation's aggregate statement deadline; defaults to `READ_DEADLINE_MS`. */
  readonly deadlineMs?: number;
  /**
   * Set for a composed tool call, whose binding settles or records the call's one effect:
   * reads and their refusals write no row here, and each body returned is reported. For a
   * mutation tool those reads are preparation and the report is discarded.
   */
  readonly disclose?: (disclosure: Disclosure) => void;
}

/**
 * Mastra `WorkspaceFilesystem` over one working set and area (WVW-07 CHANGE "Provider",
 * WSP E2 §4). Paths are mount-relative; there is no `resolveAbsolutePath` and no host path.
 * `grep` is added by the bounded executor (T05). `mkdir`, `rmdir`, `appendFile` and
 * `copyFile` are refused: directories are implied by paths and the bound tool set does not
 * use them. Document Collections is never written.
 */
export function workingFilesystem(
  options: WorkingFilesystemOptions,
): WorkspaceFilesystem {
  const { db, storyId, setId, area, fence, invocation } = options;
  const refuse =
    (operation: string) =>
    (path?: string): Promise<never> =>
      Promise.reject(new PermissionError(path ?? '/', operation));

  const recordRefusal = async (error: Refusal): Promise<void> => {
    invocation.observe({ kind: 'known-no-effect', reason: error.name });
    if (error instanceof EffectHeldError) {
      return;
    }
    await recordRefusedMutation(
      { db, storyId, fence },
      invocation,
      error instanceof ContentCorruptRefusal ? 'failed' : 'recoverable',
    );
  };

  const reads = workingReads(options, recordRefusal);

  const filesystem: WorkspaceFilesystem = {
    id: `working:${setId}:${area}`,
    name: area,
    provider: 'story-play',
    status: 'ready',
    readOnly: false,

    getInfo(): Promise<FilesystemInfo> {
      return Promise.resolve({
        id: filesystem.id,
        name: filesystem.name,
        provider: filesystem.provider,
        status: 'ready',
        readOnly: false,
        metadata: { area },
      });
    },

    ...reads.operations,
    ...workingEdits(options, reads, recordRefusal),

    appendFile: refuse('append'),
    copyFile: refuse('copy'),
    mkdir: refuse('mkdir'),
    rmdir: refuse('rmdir'),
  };
  return filesystem;
}
