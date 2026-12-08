// Synthetic editing tools: read_editable_v1, replace_label_v1 with one committed-write slot (WIV-M04).
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
} from '../../../dist/tools/local-tool.js';

const idSchema = z.string().regex(/^[a-z0-9_-]{1,48}$/);
const projection = z.strictObject({
  recordId: idSchema,
  revision: z.number().int().min(0).max(1_000_001),
  label: z.string().max(120),
});

/**
 * scope: { active: boolean, editableIds: Set<string> } (trusted, rechecked per call).
 * options.afterCommit: called synchronously after the commit (e.g. to abort).
 * options.loseAck: the commit applies but the acknowledgement is lost.
 * options.corruptProjection: the committed result violates the output schema.
 * The slot is bound only by an applied or unknown effect; refusals never bind it.
 */
export function createEditingTools(scope, slotTarget, initial, options = {}) {
  const records = new Map(
    Object.entries(initial).map(([id, r]) => [id, { ...r }]),
  );
  const slot = { intentId: `intent:${slotTarget}`, bound: undefined };
  const counters = { writes: 0, reads: 0 };
  const editable = (id) =>
    scope.active && scope.editableIds.has(id) && records.has(id);
  const same = (a, b) =>
    a.recordId === b.recordId &&
    a.expectedRevision === b.expectedRevision &&
    a.label === b.label;

  const readEditable = bindLocalTool(
    {
      name: 'read_editable_v1',
      description: 'Read the editable target label and revision.',
      kind: 'read',
      inputSchema: z.strictObject({ recordId: idSchema }),
      outputSchema: projection,
    },
    async ({ recordId }) => {
      counters.reads += 1;
      if (!scope.active)
        throw new LocalToolRefusal('denied', 'authorization-revoked');
      if (!editable(recordId))
        throw new LocalToolRefusal('recoverable', 'not-available');
      const { label, revision } = records.get(recordId);
      return { recordId, revision, label };
    },
  );

  const replaceLabel = bindLocalTool(
    {
      name: 'replace_label_v1',
      description:
        'Replace the label of an editable record at its observed revision.',
      kind: 'write',
      maxInputBytes: 256,
      inputSchema: z.strictObject({
        recordId: idSchema,
        expectedRevision: z.number().int().min(0).max(1_000_000),
        label: z.string().min(1).max(120),
      }),
      outputSchema: projection,
    },
    async (input, _signal, observe) => {
      const refuse = (kind, code) => {
        observe({ kind: 'known-no-effect' }); // owner positively proves no mutation
        throw new LocalToolRefusal(kind, code);
      };
      // One synchronous compare-and-set section emulates the atomic owner transaction.
      if (!scope.active) refuse('denied', 'authorization-revoked');
      if (!editable(input.recordId)) refuse('recoverable', 'not-available');
      if (slot.bound !== undefined) {
        if (!same(slot.bound.facts, input))
          refuse('recoverable', 'slot-conflict');
        if (slot.bound.state === 'unknown') {
          observe({ kind: 'unresolved', recoveryRef: slot.bound.recoveryRef });
          throw new Error('held');
        }
        observe({ kind: 'known-applied', receiptRef: slot.bound.receiptRef }); // readback only
        return slot.bound.result;
      }
      if (input.recordId !== slotTarget) refuse('recoverable', 'wrong-target');
      const record = records.get(input.recordId);
      if (record.revision !== input.expectedRevision)
        refuse('recoverable', 'stale-revision');
      record.label = input.label;
      record.revision += 1;
      counters.writes += 1;
      const receiptRef = `receipt:${slot.intentId}`;
      const result = options.corruptProjection
        ? { recordId: input.recordId, revision: -1, label: record.label }
        : {
            recordId: input.recordId,
            revision: record.revision,
            label: record.label,
          };
      if (options.loseAck) {
        slot.bound = {
          facts: { ...input },
          state: 'unknown',
          recoveryRef: `recover:${slot.intentId}`,
        };
        observe({ kind: 'unresolved', recoveryRef: slot.bound.recoveryRef });
        throw new Error('acknowledgement lost');
      }
      slot.bound = {
        facts: { ...input },
        state: 'applied',
        receiptRef,
        result,
      };
      observe({ kind: 'known-applied', receiptRef });
      options.afterCommit?.();
      return result;
    },
  );

  return { bindings: [readEditable, replaceLabel], counters, slot, records };
}
