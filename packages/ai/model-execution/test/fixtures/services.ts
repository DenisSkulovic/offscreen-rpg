// The services as an application creates them, from what one specification supplies. Usage is the
// real one unless the specification gives its fake.
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import {
  createUsageServices,
  type UsageServices,
} from '@offscreen/usage/composition';
import {
  type StepSource as TurnStepSource,
  createModelExecutionServices,
  type CostSupplier,
  type ModelCallInput,
  type StepInvoker,
} from '../../src/index.js';
import type { OpenCallsInput as OpenCalls } from '../../src/budget/call-budget.service.js';
import { recordingLogger } from './call-world.js';

export interface ModelCallDeps {
  readonly db: Db;
  readonly invoker: StepInvoker;
  readonly clock: () => Date;
  readonly usage?: UsageServices | undefined;
  readonly logger?: Pick<Logger, 'warn' | 'error'> | undefined;
}

export const servicesOf = (deps: {
  readonly db: Db;
  readonly usage?: UsageServices | undefined;
  readonly clock?: () => Date;
  readonly suppliers?: readonly CostSupplier[];
  readonly logger?: Pick<Logger, 'warn' | 'error'> | undefined;
}) =>
  createModelExecutionServices({
    db: deps.db,
    usage: deps.usage ?? createUsageServices(),
    clock: deps.clock ?? (() => new Date()),
    suppliers: deps.suppliers,
    logger: deps.logger ?? recordingLogger(),
  });

export const runModelCall = (deps: ModelCallDeps, input: ModelCallInput) =>
  servicesOf(deps).calls.runModelCall(deps.invoker, input);

export const generateStep = (deps: ModelCallDeps, source: TurnStepSource) =>
  servicesOf(deps).calls.generateStep(deps.invoker, source);

export const settleOpenCalls = (
  db: Db,
  {
    usage,
    ...input
  }: OpenCalls & { readonly usage?: UsageServices | undefined },
) => servicesOf({ db, usage }).budget.settleOpenCalls(input);

export const reconcileCosts = (
  deps: {
    readonly db: Db;
    readonly usage?: UsageServices | undefined;
    readonly suppliers: readonly CostSupplier[];
  },
  limits: { readonly rows: number; readonly budgetMs: number },
  signal: AbortSignal,
) => servicesOf(deps).reconciliation.reconcileCosts(limits, signal);
