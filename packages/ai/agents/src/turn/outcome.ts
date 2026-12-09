// Workflow-safe closed turn outcome (AGT §6a, record §2.4). Pure data; no imports.
// Public status is fixed at the first sticky stop. Known and unresolved effects are kept apart.
import type { JSONValue } from 'ai';

export type TurnState =
  'completed' | 'limit-reached' | 'denied' | 'failed' | 'cancelled';
export type TurnCode =
  | 'ok'
  | 'invalid-admission'
  | 'invalid-proposal'
  | 'effect-denied'
  | 'duplicate-conflict'
  | 'step-limit'
  | 'tool-limit'
  | 'context-limit'
  | 'deadline'
  | 'capacity-limit'
  | 'generation-limit'
  | 'cancelled'
  | 'generation-failed'
  | 'generation-unresolved'
  | 'effect-failed'
  | 'unknown-effect'
  | 'invalid-answer'
  | 'cleanup-unconfirmed';

export const TURN_CODE_STATE: Readonly<Record<TurnCode, TurnState>> =
  Object.freeze({
    ok: 'completed',
    'invalid-admission': 'denied',
    'invalid-proposal': 'denied',
    'effect-denied': 'denied',
    'duplicate-conflict': 'denied',
    'step-limit': 'limit-reached',
    'tool-limit': 'limit-reached',
    'context-limit': 'limit-reached',
    deadline: 'limit-reached',
    'capacity-limit': 'limit-reached',
    'generation-limit': 'limit-reached',
    cancelled: 'cancelled',
    'generation-failed': 'failed',
    'generation-unresolved': 'failed',
    'effect-failed': 'failed',
    'unknown-effect': 'failed',
    'invalid-answer': 'failed',
    'cleanup-unconfirmed': 'failed',
  });

export type TurnOutcome = Readonly<{
  taskId: string;
  runId: string;
  turnId: string;
  status: TurnState;
  code: TurnCode;
  answer?: string; // accepted text terminal only
  object?: JSONValue; // accepted object terminal only
  submitted?: JSONValue; // projected output of the accepted submission tool (tool terminal only)
  steps: number; // generateStep reservations
  toolAttempts: number; // reserved attempts, never refunded
  notInvoked: readonly string[]; // effect keys reserved but never passed to invokeTool, in order
  effects: Readonly<{
    knownEffectIds: readonly string[];
    unresolvedEffectRefs: readonly string[];
  }>;
  cleanup: 'settled' | 'quarantined';
}>;

export type TurnIdentity = Readonly<{
  taskId: string;
  runId: string;
  turnId: string;
}>;
export type AcceptedAnswer = Readonly<{
  answer?: string;
  object?: JSONValue;
  submitted?: JSONValue;
}>;

/**
 * Accumulates one turn's facts. The first `stop` is sticky: later stops and later text never
 * overwrite it. `finish` maps to the closed outcome; `completed` additionally requires no
 * unresolved effect and settled cleanup.
 */
export interface OutcomeRecorder {
  readonly stopped: boolean;
  readonly steps: number;
  readonly toolAttempts: number;
  reserveStep(): void;
  reserveAttempts(count: number): void;
  knownEffect(id: string): void;
  notInvoked(key: string): void;
  unresolvedEffect(ref: string): void;
  quarantine(): void;
  stop(code: TurnCode): void;
  finish(accepted?: AcceptedAnswer): TurnOutcome;
}

export function createOutcomeRecorder(identity: TurnIdentity): OutcomeRecorder {
  let steps = 0;
  let toolAttempts = 0;
  let stopCode: TurnCode | undefined;
  let quarantined = false;
  const known: string[] = [];
  const unresolved: string[] = [];
  const skipped: string[] = [];

  const build = (code: TurnCode, accepted?: AcceptedAnswer): TurnOutcome => ({
    taskId: identity.taskId,
    runId: identity.runId,
    turnId: identity.turnId,
    status: TURN_CODE_STATE[code],
    code,
    ...(code === 'ok' && accepted?.answer !== undefined
      ? { answer: accepted.answer }
      : {}),
    ...(code === 'ok' && accepted?.object !== undefined
      ? { object: accepted.object }
      : {}),
    ...(code === 'ok' && accepted?.submitted !== undefined
      ? { submitted: accepted.submitted }
      : {}),
    steps,
    toolAttempts,
    notInvoked: [...skipped],
    effects: {
      knownEffectIds: [...known],
      unresolvedEffectRefs: [...unresolved],
    },
    cleanup: quarantined || unresolved.length > 0 ? 'quarantined' : 'settled',
  });

  return {
    get stopped() {
      return stopCode !== undefined;
    },
    get steps() {
      return steps;
    },
    get toolAttempts() {
      return toolAttempts;
    },
    reserveStep() {
      steps += 1;
    },
    reserveAttempts(count) {
      toolAttempts += count;
    },
    notInvoked(key) {
      if (!skipped.includes(key)) {
        skipped.push(key);
      }
    },
    knownEffect(id) {
      if (!known.includes(id)) {
        known.push(id);
      }
    },
    unresolvedEffect(ref) {
      if (!unresolved.includes(ref)) {
        unresolved.push(ref);
      }
    },
    quarantine() {
      quarantined = true;
    },
    stop(code) {
      stopCode ??= code;
    },
    finish(accepted) {
      if (stopCode !== undefined) {
        return build(stopCode);
      }
      if (accepted === undefined) {
        return build('step-limit');
      }
      if (unresolved.length > 0) {
        return build('unknown-effect');
      }
      if (quarantined) {
        return build('cleanup-unconfirmed');
      }
      return build('ok', accepted);
    },
  };
}
