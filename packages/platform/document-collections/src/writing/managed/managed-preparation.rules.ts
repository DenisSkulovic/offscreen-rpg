import { toInvalidInput } from '../../operations/invalid-input.mapper.js';
import { prepareBatch } from '../editions/batch.rules.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import { exactBaseSchema, managerSchema } from './managed.schema.js';
import type { ManagerContext, PrepareManagedResult } from './managed.types.js';

/**
 * Validates outside SQL: shape, paths, bounds, body size and hashes. The exact base is
 * mandatory; there is no latest fallback. An empty change list is an intentional empty
 * checkpoint. Pure; no database access.
 */
export function prepareManagedEdition(
  manager: ManagerContext,
  input: unknown,
): PrepareManagedResult {
  const trusted = managerSchema.safeParse(manager);
  if (!trusted.success) {
    return {
      kind: 'invalid-input',
      issues: toInvalidInput(trusted.error).issues.map(
        (issue) => `manager.${issue}`,
      ),
    };
  }
  const base = exactBaseSchema.safeParse(input);
  if (!base.success) {
    return {
      kind: 'invalid-input',
      issues: ['baseEdition: an exact base edition is required'],
    };
  }
  const result = prepareBatch(input, { allowEmpty: true });
  if (result.kind === 'invalid-input') {
    return result;
  }
  const baseEdition = base.data.baseEdition;
  const digest = canonicalDigest(
    'publish-managed-edition',
    { userId: manager.actorId },
    {
      scopeId: manager.scopeId,
      batch: result.batch.digestInput,
    },
  );
  return {
    kind: 'ok',
    prepared: {
      scopeId: manager.scopeId,
      actorId: manager.actorId,
      baseEdition,
      digest,
      batch: result.batch,
    },
  };
}
