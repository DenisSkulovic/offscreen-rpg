import type { PreparedBody } from '../../texts/body.rules.js';
import type { PreparedChange } from './changes.types.js';
import type {
  ChangedVersion,
  EditConflict,
  EditPlan,
  EditResult,
  NewVersion,
  OpenVersion,
  PlannedChange,
} from './edit.types.js';
import { pathSetCollision } from './path.rules.js';
import type { PathCollision } from './path.rules.js';

type CreateChange = Extract<PreparedChange, { readonly kind: 'create' }>;

type RestoreChange = Extract<PreparedChange, { readonly kind: 'restore' }>;

type UpdateChange = Extract<PreparedChange, { readonly kind: 'update' }>;

type CurrentChange = Extract<
  PreparedChange,
  { readonly kind: 'update' | 'remove' }
>;

/** What a change that touches nothing adds to an edition. */
const NOTHING: EditPlan = { closes: [], opens: [], creates: [], bodies: [] };

export function planCreate(change: CreateChange, documentId: string): EditPlan {
  return {
    ...NOTHING,
    creates: [documentId],
    opens: [
      {
        documentId,
        path: change.path,
        title: change.title,
        mediaType: change.mediaType,
        labels: change.labels,
        bodyDigest: change.body.sha256,
      },
    ],
    bodies: [{ body: change.body }],
  };
}

/** `source` is the retained version of a removed document; absent when there is none. */
export function planRestore(
  change: RestoreChange,
  source: NewVersion | undefined,
): PlannedChange {
  if (source === undefined) {
    return versionConflict(change.documentId);
  }
  const opens = [{ ...source, path: change.path ?? source.path }];
  return { kind: 'planned', plan: { ...NOTHING, opens } };
}

export function notRemovedConflict(documentId: string): EditConflict {
  return { kind: 'conflict', reason: 'not_removed', documentId };
}

/** Plans an update or removal against the open version; a stale version conflicts. */
export function planCurrent(
  change: CurrentChange,
  current: OpenVersion | undefined,
): PlannedChange {
  if (current?.versionId !== change.expectedVersionId) {
    return versionConflict(change.documentId);
  }
  return {
    kind: 'planned',
    plan:
      change.kind === 'remove'
        ? { ...NOTHING, closes: [current] }
        : planUpdate(change, current),
  };
}

/** The plan of a whole batch, its changes in their order. */
export function joinPlans(plans: readonly EditPlan[]): EditPlan {
  return {
    closes: plans.flatMap((plan) => plan.closes),
    opens: plans.flatMap((plan) => plan.opens),
    creates: plans.flatMap((plan) => plan.creates),
    bodies: plans.flatMap((plan) => plan.bodies),
  };
}

/**
 * Same-content edits under the same title are a no-op. A managed batch with no changes at all
 * is an intentional empty checkpoint and does advance the edition.
 */
export function isNoOpEdit(
  changeCount: number,
  plan: EditPlan,
  titleChanged: boolean,
): boolean {
  return (
    changeCount > 0 &&
    plan.closes.length === 0 &&
    plan.opens.length === 0 &&
    !titleChanged
  );
}

/** The final path set: rename swaps judged by result, file/ancestor collisions. */
export function findPathCollision(
  open: ReadonlyMap<string, OpenVersion>,
  plan: EditPlan,
): PathCollision | undefined {
  const closing = new Set(plan.closes.map((version) => version.versionId));
  return pathSetCollision([
    ...[...open.values()]
      .filter((v) => !closing.has(v.versionId))
      .map((v) => v.path),
    ...plan.opens.map((v) => v.path),
  ]);
}

/** A new version's stored body, which the body store has written before the version is. */
export function requireBodyTextId(version: {
  readonly bodyTextId?: string | undefined;
}): string {
  if (version.bodyTextId === undefined) {
    throw new Error('Version body was not stored');
  }
  return version.bodyTextId;
}

/** The result of an edition, identical for a fresh commit and a replay. */
export function toCommittedResult(
  committed: { readonly edition: number; readonly replayed: boolean },
  changed: readonly ChangedVersion[],
  ended: readonly { readonly documentId: string }[],
): EditResult {
  const reopened = new Set(changed.map((version) => version.documentId));
  const removed = ended
    .map((row) => row.documentId)
    .filter((id) => !reopened.has(id));
  return { kind: 'committed', ...committed, changed, removed };
}

function versionConflict(documentId: string): EditConflict {
  return { kind: 'conflict', reason: 'version', documentId };
}

/** An update that changes nothing closes and opens nothing. */
function planUpdate(change: UpdateChange, current: OpenVersion): EditPlan {
  const newBody =
    change.body?.sha256 === current.bodyDigest ? undefined : change.body;
  const next = nextVersion(current, change, newBody);
  if (isSameVersion(current, next)) {
    return NOTHING;
  }
  return {
    ...NOTHING,
    closes: [current],
    opens: [next],
    bodies:
      newBody === undefined
        ? []
        : [{ body: newBody, baseTextId: current.bodyTextId }],
  };
}

/** The updated version; it keeps the stored body when the text does not change. */
function nextVersion(
  current: OpenVersion,
  change: UpdateChange,
  newBody: PreparedBody | undefined,
): NewVersion {
  return {
    documentId: current.documentId,
    path: change.path ?? current.path,
    title: change.title ?? current.title,
    mediaType: change.mediaType ?? current.mediaType,
    labels: change.labels ?? current.labels,
    bodyDigest: newBody?.sha256 ?? current.bodyDigest,
    ...(newBody === undefined ? { bodyTextId: current.bodyTextId } : {}),
  };
}

function isSameVersion(current: OpenVersion, next: NewVersion): boolean {
  return (
    current.path === next.path &&
    current.title === next.title &&
    current.mediaType === next.mediaType &&
    current.bodyDigest === next.bodyDigest &&
    current.labels.length === next.labels.length &&
    current.labels.every((label, index) => label === next.labels[index])
  );
}
