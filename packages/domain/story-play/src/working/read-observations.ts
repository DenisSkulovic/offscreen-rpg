import type { createWorkspaceTools } from '@mastra/core/workspace';
import type { Observation } from '../effects/effects.js';

/** Mastra does not export the tracker types; derive them from the supported extension point. */
type FileReadTracker = NonNullable<
  NonNullable<Parameters<typeof createWorkspaceTools>[1]>['readTracker']
>;
type FileReadRecord = NonNullable<
  Awaited<ReturnType<FileReadTracker['getReadRecord']>>
>;

/** A served revision of one document. Carries no path and no body (FND-E2-D4). */
export interface ReadObservation {
  /** `working:<area>` or `adoption:<adoption_id>`. */
  readonly scope: string;
  readonly document_id: string;
  readonly revision: number;
}

/** What the view says a path currently is; `undefined` when no document has that path. */
export interface ResolvedDocument {
  readonly scope: string;
  readonly documentId: string;
  /** The compare-and-swap token the view currently reports. */
  readonly revision: number;
}

/** Path to document identity through the working view. The only place a path is understood. */
export type ResolveDocument = (
  path: string,
) => Promise<ResolvedDocument | undefined>;

export interface ReadObservationTrackerOptions {
  readonly resolve: ResolveDocument;
  /** Observations carried in the turn's durable step results. */
  readonly seed?: readonly ReadObservation[];
  /**
   * The scope Mastra derives for the filesystem (`deriveReadScope`: provider and base path);
   * returned on records so the wrapper's scope check passes. Not the observation scope.
   */
  readonly filesystemScope?: string;
}

const keyOf = (scope: string, documentId: string) =>
  `${scope}\u0000${documentId}`;

/**
 * Mastra `FileReadTracker` over exact served-revision observations (FND-E2-D4). It holds no
 * path: each call resolves the path through the view. `recordRead` persists the revision
 * the provider reported as served for this invocation, never the post-read `stat` value
 * (PD-9); the stat time is the fallback only when nothing was reported.
 */
export class ReadObservationTracker implements FileReadTracker {
  private readonly records = new Map<string, ReadObservation>();
  private readonly served = new Map<string, number>();
  private readonly readAt = new Date(0);
  private readonly filesystemScope: string;

  constructor(private readonly options: ReadObservationTrackerOptions) {
    this.filesystemScope = options.filesystemScope ?? 'story-play';
    for (const o of options.seed ?? [])
      this.records.set(keyOf(o.scope, o.document_id), { ...o });
  }

  /** Feed the invocation's observations here; `recordRead` adopts the served revision. */
  observe(observation: Observation): void {
    if (observation.kind === 'served')
      this.served.set(
        keyOf(observation.scope, observation.documentId),
        observation.revision,
      );
  }

  async recordRead(
    path: string,
    modifiedAt: Date,
    scope?: string,
  ): Promise<void> {
    void scope; // the observation scope comes from the view, not the filesystem scope
    const doc = await this.options.resolve(path);
    if (doc === undefined) return;
    const key = keyOf(doc.scope, doc.documentId);
    this.records.set(key, {
      scope: doc.scope,
      document_id: doc.documentId,
      revision: this.served.get(key) ?? modifiedAt.getTime(),
    });
    this.served.delete(key);
  }

  async getReadRecord(path: string): Promise<FileReadRecord | undefined> {
    const doc = await this.options.resolve(path);
    if (doc === undefined) return undefined;
    const record = this.records.get(keyOf(doc.scope, doc.documentId));
    if (record === undefined) return undefined;
    return {
      path,
      readAt: this.readAt,
      modifiedAtRead: new Date(record.revision),
      scope: this.filesystemScope,
    };
  }

  async needsReRead(
    path: string,
    _currentModifiedAt: Date,
    scope?: string,
  ): Promise<{ needsReRead: boolean; reason?: string }> {
    const doc = await this.options.resolve(path);
    const record =
      doc === undefined
        ? undefined
        : this.records.get(keyOf(doc.scope, doc.documentId));
    if (doc === undefined || record === undefined)
      return {
        needsReRead: true,
        reason: `File "${path}" has not been read. You must read a file before writing to it.`,
      };
    if (scope !== undefined && scope !== this.filesystemScope)
      return {
        needsReRead: true,
        reason: `File "${path}" was read in a different filesystem. You must read a file before writing to it.`,
      };
    if (doc.revision !== record.revision)
      return {
        needsReRead: true,
        reason: `File "${path}" was modified since last read. Please re-read the file to get the latest contents.`,
      };
    return { needsReRead: false };
  }

  async clearReadRecord(path: string): Promise<void> {
    const doc = await this.options.resolve(path);
    if (doc !== undefined)
      this.records.delete(keyOf(doc.scope, doc.documentId));
  }

  clear(): void {
    this.records.clear();
    this.served.clear();
  }

  /** The observations to carry in the step result and feed the effect rows; no paths, no bodies. */
  observations(): ReadObservation[] {
    return [...this.records.values()].map((o) => ({ ...o }));
  }
}
