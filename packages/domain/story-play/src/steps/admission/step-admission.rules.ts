import { z } from 'zod';
import { MODES, type Microusd } from '../../schemas/shapes.schema.js';
import { usageRouteOf } from '../../schemas/writer-route.rules.js';
import { type WriterRoutes } from '../../schemas/writer-routes.schema.js';
import type {
  ExecutionPolicy,
  Mode,
  Refusal,
  StepKind,
  StepPolicy,
} from '../../story/story-play.types.js';

/** The deadline of one step: the Worker's shutdown grace time exceeds it. */
export const STEP_DEADLINE_MS = 5 * 60_000;

/** SP-197: the MVP work limits of one attempt, the same for every mode and step kind. */
const STEP_LIMITS = {
  steps: 40,
  toolCalls: 80,
  tokens: 200_000,
  deadlineMs: STEP_DEADLINE_MS,
} as const;

/** What a start would draw at most (SP-200). */
export interface StartOffer {
  readonly maximum: Microusd;
}

export const modeSchema = z.enum(MODES);

/** What this deployment offers and allows; fixed when the process starts. */
export interface AdmissionSettings {
  readonly policy: ExecutionPolicy;
  readonly routes: WriterRoutes;
  readonly modes: readonly Mode[];
  readonly deployment: 'development' | 'release';
}

export interface AdmissionRequest {
  readonly kind: StepKind;
  readonly mode: Mode;
  /** The most the participant agreed to spend, as the client was last told it. */
  readonly maximum: string;
  /** Whether a new story is to be open for inspection. */
  readonly inspect?: boolean;
}

/** Why a step may not be written, the first reason that applies: mode, inspection, then maximum. */
export function admissionRefusal(
  settings: AdmissionSettings,
  { kind, mode, maximum, inspect }: AdmissionRequest,
): Refusal | undefined {
  return (
    modeRefusal(settings, mode) ??
    inspectionRefusal(settings, inspect === true) ??
    maximumRefusal(settings.policy[kind][mode].cap, maximum)
  );
}

/** A mode is offered only if configured, and scripted only in development (SP-122). */
export function modeRefusal(
  { modes, deployment }: Pick<AdmissionSettings, 'modes' | 'deployment'>,
  mode: Mode,
): Refusal | undefined {
  const offered =
    modes.includes(mode) && (mode === 'live' || deployment === 'development');
  return offered ? undefined : { refused: 'mode_unavailable' };
}

/** A story may be opened for inspection only in development (SP-142). */
export function inspectionRefusal(
  { deployment }: Pick<AdmissionSettings, 'deployment'>,
  inspect: boolean,
): Refusal | undefined {
  return inspect && deployment !== 'development'
    ? { refused: 'inspection_unavailable' }
    : undefined;
}

/** A participant who agreed to less than the step's cap is told the current one (SP-32). */
function maximumRefusal(cap: string, maximum: string): Refusal | undefined {
  return BigInt(maximum) < BigInt(cap)
    ? { refused: 'maximum_changed', maximum: cap }
    : undefined;
}

/** The one Usage route the attempt may spend on, up to its cap (SP-202). */
export function toUsageAllocation(
  routes: WriterRoutes,
  mode: Mode,
  cap: bigint,
) {
  const route = routes[mode];
  if (route === undefined) {
    throw new Error(`no ${mode} writer route is configured`);
  }
  return { ...usageRouteOf(route).usageRoute, maxMicrousd: cap };
}

/** Per mode and step kind: the route's cap and the package's work limits. */
export function derivePolicy(routes: WriterRoutes): ExecutionPolicy {
  const read = (mode: Mode, kind: StepKind): StepPolicy => ({
    cap: routes[mode]?.capMicrousd[kind] ?? '0',
    ...STEP_LIMITS,
  });
  return {
    opening: {
      live: read('live', 'opening'),
      scripted: read('scripted', 'opening'),
    },
    continuation: {
      live: read('live', 'continuation'),
      scripted: read('scripted', 'continuation'),
    },
  };
}

/** The modes a deployment offers are the modes it has a route for. */
export function deriveModes(routes: WriterRoutes): Mode[] {
  return MODES.filter((mode) => routes[mode] !== undefined);
}
