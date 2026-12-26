import type {
  CancelOutcome,
  ChargeEvidence,
  DisposeOutcome,
  ResultOutcome,
  ScriptedGeneratorConfig,
  StatusOutcome,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';

export const SCRIPTED_URL = 'scripted://image/';
// The submission time and the size travel in the id, so any process answers it the same (PIX-54).
const SCRIPTED_ID = /^scripted-(\d{1,15})-(\d{1,4})x(\d{1,4})-[0-9a-f-]{36}$/u;

/** A job as its id states it. */
export interface ScriptedJob {
  readonly submittedAt: number;
  readonly width: number;
  readonly height: number;
}

type Script = ScriptedGeneratorConfig['script'];

export function readScriptedId(requestId: string): ScriptedJob | undefined {
  const match = SCRIPTED_ID.exec(requestId);
  if (match === null) {
    return undefined;
  }
  const [, at, width, height] = match;
  return {
    submittedAt: Number(at),
    width: Number(width),
    height: Number(height),
  };
}

function exact(requestId: string, costUsd: string): ChargeEvidence {
  return { state: 'exact', costUsd, effectId: requestId };
}

export function scriptedSubmission(
  script: Script,
  requestId: string,
): SubmitOutcome {
  if (script.submit === 'lost') {
    return { kind: 'unknown', reason: 'transport' };
  }
  if (script.submit === 'lost_with_id') {
    return { kind: 'unknown', reason: 'http_status', requestId };
  }
  return { kind: 'accepted', requestId };
}

export function scriptedStatus(
  script: Script,
  job: ScriptedJob | undefined,
  requestId: string,
  nowMs: number,
): StatusOutcome {
  if (job === undefined) {
    return { kind: 'not_found' };
  }
  const elapsed = nowMs - job.submittedAt;
  if (elapsed < script.delayMs / 2) {
    return { kind: 'queued' };
  }
  if (elapsed < script.delayMs) {
    return { kind: 'running' };
  }
  return script.result === 'failure'
    ? {
        kind: 'failed',
        errorType: 'scripted_failure',
        charge: exact(requestId, '0'),
      }
    : { kind: 'completed' };
}

export function scriptedResult(
  script: Script,
  job: ScriptedJob | undefined,
  requestId: string,
  nowMs: number,
): ResultOutcome {
  if (job === undefined || script.result === 'expired') {
    return { kind: 'expired' };
  }
  if (nowMs - job.submittedAt < script.delayMs || script.result === 'failure') {
    return { kind: 'unavailable', reason: 'http_status' };
  }
  return {
    kind: 'succeeded',
    image: {
      url: `${SCRIPTED_URL}${requestId}`,
      contentType: 'image/png',
      width: job.width,
      height: job.height,
    },
    flagged: script.result === 'flagged',
    charge: exact(requestId, script.costUsd),
  };
}

/** The scripted answer of a cancel or dispose; a refusal carries a fixed label (PIX-47). */
export function scriptedCancel(script: Script): CancelOutcome {
  const kind = script.cancel ?? 'cancelled';
  return kind === 'unavailable' ? { kind, reason: 'http_status' } : { kind };
}

export function scriptedDispose(script: Script): DisposeOutcome {
  const kind = script.dispose ?? 'disposed';
  return kind === 'unavailable' ? { kind, reason: 'http_status' } : { kind };
}
