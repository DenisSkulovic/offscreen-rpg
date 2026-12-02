import { z } from 'zod';
import { policyIdSchema, usageWindowDefinitionSchema } from '@offscreen/entitlements/policy';

const positiveRevision = z.number().int().positive().max(1_000_000);

const noWhitespaceOrControl = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .refine((value) => !/[\s\x00-\x1f\x7f]/.test(value), {
      message: 'Must not contain whitespace or control characters',
    });

export const budgetModelIdentitySchema = noWhitespaceOrControl(160);
export const budgetProviderIdentitySchema = noWhitespaceOrControl(100);

export const usageCapabilityV1Schema = z.literal('text.generate');

export const budgetSelectorV1Schema = z
  .strictObject({
    capability: usageCapabilityV1Schema.optional(),
    route: policyIdSchema.optional(),
    model: budgetModelIdentitySchema.optional(),
    provider: budgetProviderIdentitySchema.optional(),
    purpose: policyIdSchema.optional(),
  })
  .transform((selector) =>
    Object.keys(selector).length === 0 ? undefined : selector,
  );

export type BudgetSelectorV1 = NonNullable<
  z.infer<typeof budgetSelectorV1Schema>
>;

export const usageBudgetPolicyV1Schema = usageWindowDefinitionSchema.extend({
  selector: budgetSelectorV1Schema.optional(),
});
export type UsageBudgetPolicyV1 = z.infer<typeof usageBudgetPolicyV1Schema>;

export const budgetScopeV1Schema = z.enum(['platform', 'account', 'story']);
export type BudgetScopeV1 = z.infer<typeof budgetScopeV1Schema>;

export const budgetScopeKeyV1Schema = z.union([
  z.literal('platform'),
  z.uuid(),
]);
export type BudgetScopeKeyV1 = z.infer<typeof budgetScopeKeyV1Schema>;

export const usageBudgetRetirementV1Schema = z.strictObject({
  definition: usageBudgetPolicyV1Schema,
  retiredAt: z.iso.datetime({ offset: true }),
});
export type UsageBudgetRetirementV1 = z.infer<
  typeof usageBudgetRetirementV1Schema
>;

function unique(values: readonly string[]) {
  return new Set(values).size === values.length;
}

export const budgetScopeSnapshotV1Schema = z
  .strictObject({
    schemaVersion: z.literal(1),
    scope: budgetScopeV1Schema,
    scopeKey: budgetScopeKeyV1Schema,
    revision: positiveRevision,
    definitions: z.array(usageBudgetPolicyV1Schema).max(20),
    retired: z.array(usageBudgetRetirementV1Schema).max(100),
  })
  .superRefine((snapshot, context) => {
    if (snapshot.scope === 'platform' && snapshot.scopeKey !== 'platform') {
      context.addIssue({
        code: 'custom',
        path: ['scopeKey'],
        message: 'Platform scope requires platform scope key',
      });
    }
    if (
      (snapshot.scope === 'account' || snapshot.scope === 'story') &&
      snapshot.scopeKey === 'platform'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['scopeKey'],
        message: 'Account and story scopes require a UUID scope key',
      });
    }
    for (const definition of snapshot.definitions) {
      if (definition.scope !== snapshot.scope) {
        context.addIssue({
          code: 'custom',
          path: ['definitions'],
          message: 'Definition scope must match snapshot scope',
        });
        break;
      }
    }
    for (const entry of snapshot.retired) {
      if (entry.definition.scope !== snapshot.scope) {
        context.addIssue({
          code: 'custom',
          path: ['retired'],
          message: 'Retired definition scope must match snapshot scope',
        });
        break;
      }
    }
    const budgetIds = [
      ...snapshot.definitions.map((definition) => definition.id),
      ...snapshot.retired.map((entry) => entry.definition.id),
    ];
    if (!unique(budgetIds)) {
      context.addIssue({
        code: 'custom',
        path: ['definitions'],
        message: 'Budget IDs must be unique within the snapshot',
      });
    }
  });
export type BudgetScopeSnapshotV1 = z.infer<typeof budgetScopeSnapshotV1Schema>;

export const usageClassificationV1Schema = z.strictObject({
  capability: usageCapabilityV1Schema,
  route: policyIdSchema,
  model: budgetModelIdentitySchema,
  provider: budgetProviderIdentitySchema,
  purpose: policyIdSchema,
  accountId: z.uuid(),
  storyId: z.uuid().nullable(),
});
export type UsageClassificationV1 = z.infer<typeof usageClassificationV1Schema>;

export const budgetKeyV1Schema = z.strictObject({
  scope: budgetScopeV1Schema,
  scopeKey: budgetScopeKeyV1Schema,
  budgetId: policyIdSchema,
});
export type BudgetKeyV1 = z.infer<typeof budgetKeyV1Schema>;

export const usageMetricNameV1Schema = z.enum([
  'requests',
  'input_tokens',
  'generated_tokens',
  'microusd',
  'background_jobs',
]);
export type UsageMetricNameV1 = z.infer<typeof usageMetricNameV1Schema>;

export const usageMetricUnitV1Schema = z.enum([
  'count',
  'token',
  'microusd',
  'job',
]);
export type UsageMetricUnitV1 = z.infer<typeof usageMetricUnitV1Schema>;

const usageMetricUnitsByName = {
  requests: 'count',
  input_tokens: 'token',
  generated_tokens: 'token',
  microusd: 'microusd',
  background_jobs: 'job',
} as const satisfies Record<UsageMetricNameV1, UsageMetricUnitV1>;

export const usageMetricV1Schema = z
  .strictObject({
    metric: usageMetricNameV1Schema,
    version: z.literal(1),
    unit: usageMetricUnitV1Schema,
  })
  .superRefine((definition, context) => {
    if (definition.unit !== usageMetricUnitsByName[definition.metric]) {
      context.addIssue({
        code: 'custom',
        path: ['unit'],
        message: 'Metric unit does not match the version 1 registry',
      });
    }
  });
export type UsageMetricV1 = z.infer<typeof usageMetricV1Schema>;