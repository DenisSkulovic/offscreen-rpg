/** Exact SCHEMA section 2 managed transaction policies (fixture budgets). */
import type { TransactionPolicy } from '@offscreen/db';

export const POLICY_NAMES = [
  'claim',
  'ack',
  'init',
  'reserve-start',
  'observe',
  'bind',
  'gate',
  'prepare',
  'invoke',
  'settle',
  'present',
  'deliver',
  'body',
  'seal',
  'result',
  'reserve-publication',
  'publish',
  'reconcile',
] as const;
export type PolicyName = (typeof POLICY_NAMES)[number];

function make(name: string): TransactionPolicy {
  return Object.freeze({
    name,
    workload: 'worker',
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 3000,
    statementTimeoutMs: 2000,
    lockTimeoutMs: 500,
  });
}

export const storyExecutionPolicies: Readonly<
  Record<PolicyName, TransactionPolicy>
> = Object.freeze(
  Object.fromEntries(
    POLICY_NAMES.map((n) => [n, make(`story-execution.${n}`)]),
  ) as Record<PolicyName, TransactionPolicy>,
);

/** Read-only diagnostic snapshot; same bounds, repeatable read. */
export const diagnosticPolicy: TransactionPolicy = Object.freeze({
  ...make('story-execution.diagnostic'),
  isolation: 'repeatable read',
  readOnly: true,
});
