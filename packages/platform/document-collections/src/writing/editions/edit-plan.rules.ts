import type { PreparedBody } from '../../texts/body.rules.js';
import type { PreparedChange } from './changes.types.js';
import type {
  ChangedVersion,
  EditConflict,
  EditPlan,
  EditResult,
  NewVersion,
  OpenVersion,
} from './edit.types.js';
import { pathSetCollision, type PathCollision } from './path.rules.js';

type CreateChange = Extract<PreparedChange, { kind: 'create' }>;
type RestoreChange = Extract<PreparedChange, { kind: 'restore' }>;
type CurrentChange = Extract<PreparedChange, { kind: 'update' | 'remove' }>;

export function planCreate(
  plan: EditPlan,
  change: CreateChange,
  documentId: string,
): void {
  plan.creates.push(documentId);
  plan.opens.push({
    documentId,
    path: change.path,
    title: change.title,
    mediaType: change.mediaType,
    labels: change.labels,
    bodyDigest: change.body.sha256,
  });
  plan.bodies.push({ body: change.body });
}

/** `source` is the retained version of a removed document; absent when there is none. */
export function planRestore(
  plan: EditPlan,
  change: RestoreChange,
  source: NewVersion | undefined,
): EditConflict | undefined {
  if (source === undefined) {
    return versionConflict(change.documentId);
  }
  plan.opens.push({ ...source, path: change.path ?? source.path });
  return undefined;
}

export function notRemovedConflict(documentId: string): EditConflict {
  return { kind: 'conflict', reason: 'not-removed', documentId };
}

/** Plans an update or removal against the open version; a stale version conflicts. */
export function planCurrent(
  plan: EditPlan,
  change: CurrentChange,
  current: OpenVersion | undefined,
): EditConflict | undefined {
  if (current?.versionId !== change.expectedVersionId) {
    return versionConflict(change.documentId);
  }
  if (change.kind === 'remove') {
    plan.closes.push(current);
  } else {
    planUpdate(plan, change, current);
  }
  return undefined;
}

/** An update that changes nothing closes and opens nothing. */
function planUpdate(
  plan: EditPlan,
  change: Extract<PreparedChange, { kind: 'update' }>,
  current: OpenVersion,
): void {
  const newBody =
    change.body?.sha256 === current.bodyDigest ? undefined : change.body;
  const next = nextVersion(current, change, newBody);
  if (isSameVersion(current, next)) {
    return;
  }
  plan.closes.push(current);
  plan.opens.push(next);
  if (newBody !== undefined) {
    plan.bodies.push({ body: newBody, baseTextId: current.bodyTextId });
  }
}

/** The updated version; it keeps the stored body when the text does not change. */
function nextVersion(
  current: OpenVersion,
  change: Extract<PreparedChange, { kind: 'update' }>,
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
  bodyTextId?: string | undefined;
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
