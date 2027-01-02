// What one Mastra tool call did to its provider (AGT-60, AGT-64, AGT-65): whether it entered a
// mutating filesystem method, and which host refusals its reads met, even when Mastra swallowed them.
import type { CorrectionCode } from '../context/result-wording.rules.js';
import type { AnyWorkspace } from '@mastra/core/workspace';
import { LocalToolRefusal } from './invocation.errors.js';
import { mastraRefusal } from './mastra-refusal.rules.js';
import { findFilesystem } from './pinned-workspace.rules.js';
import type { RefusalOf } from './workspace-tool.types.js';

const MUTATING_FILESYSTEM_METHODS: ReadonlySet<PropertyKey> = new Set([
  'writeFile',
  'appendFile',
  'deleteFile',
  'copyFile',
  'moveFile',
  'mkdir',
  'rmdir',
]);

/** What one call did through its tracked workspace. */
export class ProviderCallsState {
  /** A mutating filesystem method was entered. */
  enteredMutation = false;
  /** Host refusals of rejected non-mutating calls, whether or not Mastra let the error through. */
  readonly readRefusals: LocalToolRefusal[] = [];

  constructor(private readonly hostRefusalOf: RefusalOf | undefined) {}

  /** The refusal a call reports: a read reports a denial wherever it occurred, and a swallowed refusal over Mastra's partial result. */
  refusal(
    kind: 'read' | 'write',
    thrown: LocalToolRefusal | undefined,
  ): LocalToolRefusal | undefined {
    if (kind === 'write') {
      return thrown;
    }
    const all =
      thrown === undefined ? this.readRefusals : [thrown, ...this.readRefusals];
    return all.find((refusal) => refusal.refusal === 'denied') ?? all[0];
  }

  /** The classification of a thrown error: Mastra's own first, then the host's mapping. */
  classify(error: unknown): LocalToolRefusal | undefined {
    return mastraRefusal(error) ?? this.hostRefusalOf?.(error);
  }

  /**
   * AGT-152, AGT-153: some Mastra tools report a failure in what they return. A write that entered no
   * mutating method changed nothing; grep says `Error:` for a pattern it could not run.
   */
  failureInText(kind: 'read' | 'write', name: string, value: unknown): void {
    if (typeof value !== 'string') {
      return;
    }
    if (kind === 'write' && !this.enteredMutation) {
      throw new LocalToolRefusal(
        'recoverable',
        'not-applied' satisfies CorrectionCode,
        value,
      );
    }
    if (name === 'grep' && value.startsWith('Error: ')) {
      throw new LocalToolRefusal(
        'recoverable',
        'invalid-pattern' satisfies CorrectionCode,
        value,
      );
    }
  }

  private noteRead(result: Promise<unknown>): void {
    result.catch((error: unknown) => {
      // A Mastra error that Mastra swallows leaves its result standing (AGT-154).
      const refusal =
        mastraRefusal(error) === undefined
          ? this.hostRefusalOf?.(error)
          : undefined;
      if (refusal !== undefined) {
        this.readRefusals.push(refusal);
      }
    });
  }

  /** Views the workspace through a filesystem that records what the call did before delegating. */
  track(workspace: AnyWorkspace): AnyWorkspace {
    const fs = findFilesystem(workspace);
    if (fs === undefined) {
      throw new Error('workspace has no filesystem');
    }
    const trackedFs = new Proxy(fs, {
      get: (target, prop) => {
        const member: unknown = Reflect.get(target, prop);
        if (typeof member !== 'function') {
          return member;
        }
        const mutating = MUTATING_FILESYSTEM_METHODS.has(prop);
        return (...args: unknown[]) => {
          this.enteredMutation ||= mutating;
          const result: unknown = Reflect.apply(member, target, args);
          if (!mutating && result instanceof Promise) {
            this.noteRead(result);
          }
          return result;
        };
      },
    });
    return new Proxy(workspace, {
      get: (target, prop) => {
        const member: unknown =
          prop === 'filesystem' ? trackedFs : Reflect.get(target, prop);
        return member;
      },
    });
  }
}
