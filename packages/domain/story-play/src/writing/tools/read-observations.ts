import type { createWorkspaceTools } from '@mastra/core/workspace';
import { z } from 'zod';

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
  /**
   * The scope Mastra derives for the filesystem (`deriveReadScope`: provider and base path);
   * returned on records so the wrapper's scope check passes. Not the observation scope.
   */
  readonly filesystemScope?: string;
}

const keyOf = (scope: string, documentId: string) =>
  `${scope}\u0000${documentId}`;

/** One tool call reads at most one new document, and a turn has at most this many calls. */
export const MAX_READ_OBSERVATIONS = 120;

/** What may travel between tool Activities: working documents only, each listed once. */
const snapshotSchema = z
  .array(
    z.strictObject({
      scope: z.enum(['working:candidate', 'working:scratch']),
      document_id: z.guid(),
      revision: z.int().nonnegative(),
    }),
  )
  .max(MAX_READ_OBSERVATIONS)
  .refine(
    (list) =>
      new Set(list.map((o) => keyOf(o.scope, o.document_id))).size ===
      list.length,
    'duplicate read observation',
  );

/**
 * Mastra `FileReadTracker` over exact served-revision observations (FND-E2-D4). It holds no
 * path: a lookup resolves the path through the view and compares identity and revision with
 * what was served. Only `record` makes a record, after a successful, settled file read (PD-9).
 */
export class ReadObservationTracker implements FileReadTracker {
  private readonly records = new Map<string, ReadObservation>();
  private readonly readAt = new Date(0);
  private readonly filesystemScope: string;

  constructor(private readonly options: ReadObservationTrackerOptions) {
    this.filesystemScope = options.filesystemScope ?? 'story-play';
  }

  /**
   * Replaces every record with the snapshot of the last acknowledged tool call. A missing,
   * malformed or oversized snapshot throws; it is never truncated or read as empty.
   */
  restore(snapshot: unknown): void {
    const observations = snapshotSchema.parse(snapshot);
    this.clear();
    for (const observation of observations) {
      this.record(observation);
    }
  }

  /** The records to hand to the next tool call, held to the same rules as `restore`. */
  snapshot(): ReadObservation[] {
    return snapshotSchema.parse(this.observations());
  }

  /** Adopts the revision of one document that a file read disclosed. */
  record(observation: ReadObservation): void {
    const { scope, document_id, revision } = observation;
    this.records.set(keyOf(scope, document_id), {
      scope,
      document_id,
      revision,
    });
  }

  /** Mastra's post-read hook has only a path and a later time, which identify nothing served. */
  async recordRead(
    path: string,
    modifiedAt: Date,
    scope?: string,
  ): Promise<void> {
    void [path, modifiedAt, scope];
  }

  async getReadRecord(path: string): Promise<FileReadRecord | undefined> {
    const doc = await this.options.resolve(path);
    if (doc === undefined) {
      return undefined;
    }
    const record = this.records.get(keyOf(doc.scope, doc.documentId));
    if (record === undefined) {
      return undefined;
    }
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
    if (doc === undefined || record === undefined) {
      return {
        needsReRead: true,
        reason: `File "${path}" has not been read. You must read a file before writing to it.`,
      };
    }
    if (scope !== undefined && scope !== this.filesystemScope) {
      return {
        needsReRead: true,
        reason: `File "${path}" was read in a different filesystem. You must read a file before writing to it.`,
      };
    }
    if (doc.revision !== record.revision) {
      return {
        needsReRead: true,
        reason: `File "${path}" was modified since last read. Please re-read the file to get the latest contents.`,
      };
    }
    return { needsReRead: false };
  }

  async clearReadRecord(path: string): Promise<void> {
    const doc = await this.options.resolve(path);
    if (doc !== undefined) {
      this.records.delete(keyOf(doc.scope, doc.documentId));
    }
  }

  clear(): void {
    this.records.clear();
  }

  /** A copy of the records; no paths, no bodies. */
  observations(): ReadObservation[] {
    return [...this.records.values()].map((o) => ({ ...o }));
  }
}
