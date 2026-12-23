import type { PlannedBody } from '../../texts/body.rules.js';
import type {
  Actor,
  Forbidden,
  NotAvailable,
  OperationAction,
  OperationConflict,
  Retired,
} from '../../operations/operation.types.js';
import type { PreparedBatch } from './changes.types.js';
import type { PathCollision } from './path.rules.js';

export interface ChangedVersion {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
}

export type EditResult =
  | {
      readonly kind: 'committed';
      readonly edition: number;
      readonly replayed: boolean;
      /** Versions opened at the new edition (creates, updates, renames, restores). */
      readonly changed: readonly ChangedVersion[];
      /** Documents whose open interval ended at the new edition without a successor. */
      readonly removed: readonly string[];
    }
  | { readonly kind: 'no-op'; readonly replayed: boolean }
  | {
      readonly kind: 'conflict';
      readonly reason: 'base-edition' | 'version' | 'not-removed';
      readonly documentId?: string;
    }
  | { readonly kind: 'path-conflict'; readonly collision: PathCollision }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] }
  | NotAvailable
  | Forbidden
  | Retired
  | OperationConflict;

export type EditConflict = Extract<EditResult, { kind: 'conflict' }>;

/** Who is writing: a named ordinary member, or a trusted manager of one managed scope. */
export type EditAccess =
  | { readonly kind: 'ordinary' }
  | { readonly kind: 'managed'; readonly scopeId: string };

/** One prepared batch to commit; an ordinary write unless `access` says otherwise. */
export interface EditionWrite {
  readonly batch: PreparedBatch;
  readonly digest: string;
  readonly access?: EditAccess | undefined;
}

export interface OpenVersion {
  documentId: string;
  versionId: string;
  path: string;
  title: string;
  mediaType: string;
  labels: string[];
  bodyTextId: string;
  bodyDigest: string;
}

/** A version to open; `bodyTextId` is absent while its body is not stored yet. */
export interface NewVersion {
  documentId: string;
  path: string;
  title: string;
  mediaType: string;
  labels: string[];
  bodyDigest: string;
  bodyTextId?: string;
}

/** What one edition closes, opens and stores. */
export interface EditPlan {
  closes: OpenVersion[];
  opens: NewVersion[];
  creates: string[];
  bodies: PlannedBody[];
}

/** The receipted operation a write records. */
export interface WriteOperation {
  readonly collectionId: string;
  readonly operationId: string;
  readonly actor: Actor;
  readonly action: OperationAction;
  readonly digest: string;
}

/** An admitted write, a replayed edition to read back, or the final answer. */
export type Admission =
  | { readonly kind: 'admitted' }
  | { readonly kind: 'replayed'; readonly edition: number }
  | { readonly kind: 'answered'; readonly result: EditResult };

export type ChangePlan =
  | {
      readonly kind: 'plan';
      readonly plan: EditPlan;
      readonly open: ReadonlyMap<string, OpenVersion>;
    }
  | EditConflict;

export interface NewEdition {
  readonly edition: number;
  readonly title: string;
  readonly plan: EditPlan;
}
