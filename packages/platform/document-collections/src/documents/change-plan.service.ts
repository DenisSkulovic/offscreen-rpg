import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import type { PreparedChange } from './changes.types.js';
import {
  notRemovedConflict,
  planCreate,
  planCurrent,
  planRestore,
} from './edit-plan.rules.js';
import type { EditConflict, EditPlan, OpenVersion } from './edit.types.js';
import type { VersionStateRepository } from './version-state.repository.js';

export type ChangePlan =
  | {
      readonly kind: 'plan';
      readonly plan: EditPlan;
      readonly open: ReadonlyMap<string, OpenVersion>;
    }
  | EditConflict;

/** Turns typed changes into intervals to close and open; refuses stale versions. */
export class ChangePlanService {
  constructor(private readonly versions: VersionStateRepository) {}

  async planChanges(
    tx: Tx,
    collectionId: string,
    changes: readonly PreparedChange[],
  ): Promise<ChangePlan> {
    const rows = await this.versions.listOpen(tx, collectionId);
    const open = new Map(rows.map((row) => [row.documentId, row]));
    const plan: EditPlan = { closes: [], opens: [], creates: [], bodies: [] };
    for (const change of changes) {
      const conflict = await this.planChange(
        tx,
        { collectionId, open, plan },
        change,
      );
      if (conflict !== undefined) {
        return conflict;
      }
    }
    return { kind: 'plan', plan, open };
  }

  private async planChange(
    tx: Tx,
    planning: {
      readonly collectionId: string;
      readonly open: ReadonlyMap<string, OpenVersion>;
      readonly plan: EditPlan;
    },
    change: PreparedChange,
  ): Promise<EditConflict | undefined> {
    const { collectionId, open, plan } = planning;
    if (change.kind === 'create') {
      planCreate(plan, change, randomUUID());
      return undefined;
    }
    const current = open.get(change.documentId);
    if (change.kind !== 'restore') {
      return planCurrent(plan, change, current);
    }
    if (current !== undefined) {
      return notRemovedConflict(change.documentId);
    }
    const source = await this.versions.findRetained(
      tx,
      collectionId,
      change.documentId,
      change.fromVersionId,
    );
    return planRestore(plan, change, source);
  }
}
