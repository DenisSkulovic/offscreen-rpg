import { chamberInspectorSchema } from '@offscreen/lab-interface/chamber';
import {
  qaEvidenceBundleSchema,
  qaJourneyCaseSchema,
  qaRunSchema,
  qaRunSummarySchema,
  type FinalizeQaRun,
  type OpenQaRun,
  type RecordQaStage,
} from '@offscreen/lab-interface/qa';
import { z } from 'zod';
import {
  assertCurrentOwner,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';
import {
  preferNewerSnapshot,
  readSnapshotFromResponse,
  readStorySnapshot,
  submitStoryJson,
} from '@/src/lib/story-transport';

export {
  preferNewerSnapshot,
  readSnapshotFromResponse,
  readStorySnapshot,
  submitStoryJson,
};

export async function readChamberInspector(
  capture: OwnerCapture,
  storyId: string,
  signal?: AbortSignal,
) {
  const response = await webFetch(
    capture,
    `/chamber-tools/stories/${storyId}`,
    signal === undefined ? {} : { signal },
  );
  if (response.status === 404) {
    assertCurrentOwner(capture);
    return null;
  }
  if (!response.ok) {
    throw new Error('Unavailable');
  }
  const parsed = chamberInspectorSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

async function qaRequest(
  capture: OwnerCapture,
  path: string,
  init?: { method: 'PUT'; body: string },
) {
  const response = await webFetch(
    capture,
    path,
    init
      ? {
          method: init.method,
          headers: { 'content-type': 'application/json' },
          body: init.body,
        }
      : {},
  );
  if (!response.ok) {
    const code = (await response.json().catch(() => null)) as {
      code?: string;
    } | null;
    assertCurrentOwner(capture);
    throw new Error(code?.code ?? 'qa_unavailable');
  }
  return response;
}

async function qaJson<T>(
  capture: OwnerCapture,
  response: Response,
  parse: (value: unknown) => T,
) {
  const parsed = parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

export async function readQaCases(capture: OwnerCapture) {
  const response = await qaRequest(capture, '/chamber-tools/qa/cases');
  return qaJson(capture, response, (v) =>
    z.array(qaJourneyCaseSchema).parse(v),
  );
}

export async function readQaRun(capture: OwnerCapture, runId: string) {
  const response = await qaRequest(capture, `/chamber-tools/qa/runs/${runId}`);
  return qaJson(capture, response, (v) => qaRunSchema.parse(v));
}

export async function readQaRuns(capture: OwnerCapture) {
  const response = await qaRequest(capture, '/chamber-tools/qa/runs');
  return qaJson(capture, response, (v) => z.array(qaRunSummarySchema).parse(v));
}

export async function openQaRun(
  capture: OwnerCapture,
  runId: string,
  body: OpenQaRun,
) {
  const response = await qaRequest(capture, `/chamber-tools/qa/runs/${runId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return qaJson(capture, response, (v) => qaRunSchema.parse(v));
}

export async function recordQaStage(
  capture: OwnerCapture,
  runId: string,
  stageId: string,
  body: RecordQaStage,
) {
  const response = await qaRequest(
    capture,
    `/chamber-tools/qa/runs/${runId}/stages/${stageId}`,
    { method: 'PUT', body: JSON.stringify(body) },
  );
  return qaJson(capture, response, (v) => qaRunSchema.parse(v));
}

export async function finalizeQaRun(
  capture: OwnerCapture,
  runId: string,
  body: FinalizeQaRun,
) {
  const response = await qaRequest(
    capture,
    `/chamber-tools/qa/runs/${runId}/finalization`,
    { method: 'PUT', body: JSON.stringify(body) },
  );
  return qaJson(capture, response, (v) => qaRunSchema.parse(v));
}

export async function readQaEvidence(capture: OwnerCapture, runId: string) {
  const response = await qaRequest(
    capture,
    `/chamber-tools/qa/runs/${runId}/evidence`,
  );
  return qaJson(capture, response, (v) => qaEvidenceBundleSchema.parse(v));
}
