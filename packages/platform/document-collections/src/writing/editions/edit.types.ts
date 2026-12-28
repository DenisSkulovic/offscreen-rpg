import type { PlannedBody } from '../../texts/body.rules.js';
import type {
  Actor,
  Forbidden,
  NotAvailable,
  OperationAction,
  OperationConflict,
  Retired,
} from '../../operations/operation.types.js';
import type { PreparedBatch, ChangeIssue } from './changes.types.js';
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
  | { readonly kind: 'no_op'; readonly replayed: boolean }
  | {
      readonly kind: 'conflict';
      readonly reason: 'base_edition' | 'version' | 'not_removed';
      readonly documentId?: string;
    }
  | { readonly kind: 'path_conflict'; readonly collision: PathCollision }
  | { readonly kind: 'invalid_input'; readonly issues: readonly ChangeIssue[] }
  | NotAvailable
  | Forbidden
  | Retired
  | OperationConflict;

export type EditConflict = Extract<EditResult, { readonly kind: 'conflict' }>;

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
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly title: string;
  readonly mediaType: string;
  readonly labels: readonly string[];
  readonly bodyTextId: string;
  readonly bodyDigest: string;
}

/** A version to open; `bodyTextId` is absent while its body is not stored yet. */
export interface NewVersion {
  readonly documentId: string;
  readonly path: string;
  readonly title: string;
  readonly mediaType: string;
  readonly labels: readonly string[];
  readonly bodyDigest: string;
  readonly bodyTextId?: string;
}

/** The row of a version that opens at an edition. */
export interface OpenedVersion {
  readonly collectionId: string;
  readonly documentId: string;
  readonly fromEdition: number;
  readonly versionId: string;
  readonly path: string;
  readonly title: string;
  readonly mediaType: string;
  readonly labels: readonly string[];
  readonly bodyTextId: string;
}

/** What one edition closes, opens and stores. */
export interface EditPlan {
  readonly closes: readonly OpenVersion[];
  readonly opens: readonly NewVersion[];
  readonly creates: readonly string[];
  readonly bodies: readonly PlannedBody[];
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

/** What one change adds to the edition, or why it cannot. */
export type PlannedChange =
  { readonly kind: 'planned'; readonly plan: EditPlan } | EditConflict;

export type ChangePlan =
  | {
      readonly kind: 'planned';
      readonly plan: EditPlan;
      readonly open: ReadonlyMap<string, OpenVersion>;
    }
  | EditConflict;

export interface NewEdition {
  readonly edition: number;
  readonly title: string;
  readonly plan: EditPlan;
}
