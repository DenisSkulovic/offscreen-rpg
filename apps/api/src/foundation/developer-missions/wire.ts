/**
 * Pure wire validation and projection for the private developer mission API.
 * No Nest/Express/Node imports; shared by the runtime and the operator helper.
 * Never returns raw errors, input, headers or history.
 */

export const INPUT_LIMIT = 4096;
export const COMPLETED_TEXT = '[synthetic] Hello, traveller.';

const MISSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DENIAL_CODE = /^[a-z][a-z0-9-]{0,63}$/;

export function isMissionId(value: unknown): value is string {
  return typeof value === 'string' && MISSION_ID.test(value);
}

export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID.test(value);
}

/** True when the string has no lone UTF-16 surrogate. */
export function isWellFormedString(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return false;
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** Exact `{input: string}`: nonblank, untrimmed value preserved, <=4096 units, well-formed. */
export function parseSubmitBody(raw: unknown): { readonly input: string } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Object.keys(raw);
  if (keys.length !== 1 || keys[0] !== 'input') return null;
  const input = (raw as Record<string, unknown>).input;
  if (typeof input !== 'string') return null;
  if (input.length > INPUT_LIMIT || input.trim().length === 0 || !isWellFormedString(input)) return null;
  return { input };
}

export type WireErrorCode =
  | 'invalid-request'
  | 'body-too-large'
  | 'unsupported-media'
  | 'admission-busy'
  | 'not-ready'
  | 'already-started'
  | 'execution-mismatch'
  | 'execution-unknown'
  | 'start-uncertain'
  | 'observation-unavailable';

export const WIRE_ERROR_STATUS: Readonly<Record<WireErrorCode, 400 | 404 | 409 | 413 | 415 | 429 | 503>> =
  Object.freeze({
    'invalid-request': 400,
    'body-too-large': 413,
    'unsupported-media': 415,
    'admission-busy': 429,
    'not-ready': 503,
    'already-started': 409,
    'execution-mismatch': 409,
    'execution-unknown': 404,
    'start-uncertain': 503,
    'observation-unavailable': 503,
  });

export interface WireResponse {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
}

export function projectError(code: WireErrorCode): WireResponse {
  return { status: WIRE_ERROR_STATUS[code], body: { code } };
}

const TERMINAL_CODE: Readonly<Record<string, string>> = Object.freeze({
  failed: 'workflow-failed',
  cancelled: 'workflow-cancelled',
  terminated: 'workflow-terminated',
  'timed-out': 'workflow-timed-out',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Project a typed MissionReply (structurally typed here so no domain import is
 * needed). `operation` selects the only legal success: submit -> 202 accepted;
 * reconcile/get -> 200 observed state. Any shape that is not exactly the
 * contract is refused statically (submit: start-uncertain, never a 202;
 * observation: execution-mismatch). Output keys are rebuilt, never spread.
 */
export function projectMissionReply(operation: 'submit' | 'reconcile' | 'get', reply: unknown): WireResponse {
  const refusal = projectError(operation === 'submit' ? 'start-uncertain' : 'execution-mismatch');
  if (!isRecord(reply)) return refusal;
  if (reply.ok === false) {
    const code = reply.code;
    if (typeof code !== 'string' || !Object.hasOwn(WIRE_ERROR_STATUS, code)) return refusal;
    // Only replies the adapter may legitimately produce for the operation.
    const allowed: readonly string[] =
      operation === 'submit'
        ? ['not-ready', 'already-started', 'start-uncertain']
        : ['execution-mismatch', 'execution-unknown', 'observation-unavailable'];
    if (!allowed.includes(code)) return refusal;
    return projectError(code as WireErrorCode);
  }
  if (reply.ok !== true) return refusal;
  const { missionId, workflowId, runId, status } = reply;
  if (!isMissionId(missionId) || workflowId !== `agent-core-e1-${missionId}` || !isRunId(runId)) return refusal;
  const ids = { missionId, workflowId, runId };
  if (operation === 'submit') {
    return status === 'accepted' ? { status: 202, body: { ...ids, state: 'accepted' } } : refusal;
  }
  switch (status) {
    case 'running':
      return { status: 200, body: { ...ids, state: 'running' } };
    case 'completed':
      return {
        status: 200,
        body: { ...ids, state: 'completed', outcome: { status: 'completed', text: COMPLETED_TEXT, steps: 1, toolCalls: 0 } },
      };
    case 'denied': {
      const code = reply.code;
      if (typeof code !== 'string' || !DENIAL_CODE.test(code)) return refusal;
      return {
        status: 200,
        body: { ...ids, state: 'denied', outcome: { status: 'denied', code, steps: 0, toolCalls: 0 } },
      };
    }
    case 'failed':
    case 'cancelled':
    case 'terminated':
    case 'timed-out':
      return reply.code === TERMINAL_CODE[status]
        ? { status: 200, body: { ...ids, state: status, code: TERMINAL_CODE[status] } }
        : refusal;
    default:
      return refusal;
  }
}
