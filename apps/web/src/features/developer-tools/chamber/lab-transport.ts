import { z } from 'zod';
import {
  assertCurrentOwner,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';

const scenarioSchema = z.object({
  id: z.string(),
  version: z.number(),
  name: z.string(),
  family: z.string(),
  costClass: z.string(),
  availabilityPerLane: z.record(z.string(), z.unknown()),
  searchTags: z.array(z.string()),
});

const openResultSchema = z.object({
  runId: z.string().uuid(),
  snapshot: z.object({
    runId: z.string().uuid(),
    lane: z.string(),
    lifecycle: z.string(),
    revision: z.number(),
    seed: z.number(),
    fixtureHash: z.string().nullable(),
    nextOrdinal: z.number(),
    breakpoint: z.string().nullable(),
    evidenceTier: z.string(),
  }),
  scenarioId: z.string(),
  scenarioVersion: z.number(),
  lane: z.string(),
  unavailableReason: z.string().nullable(),
});

async function labRequest(
  capture: OwnerCapture,
  path: string,
  init?: { method: 'PUT'; body?: string },
) {
  const response = await webFetch(
    capture,
    path,
    init
      ? {
          method: init.method,
          ...(init.body === undefined
            ? {}
            : {
                headers: { 'content-type': 'application/json' },
                body: init.body,
              }),
        }
      : {},
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
    } | null;
    assertCurrentOwner(capture);
    throw new Error(payload?.message ?? payload?.code ?? 'lab_unavailable');
  }
  return response;
}

async function labJson<T>(
  capture: OwnerCapture,
  response: Response,
  parse: (value: unknown) => T,
) {
  const parsed = parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

export async function readLabScenarios(capture: OwnerCapture, q?: string) {
  const query = q ? `?q=${encodeURIComponent(q)}` : '';
  const response = await labRequest(
    capture,
    `/chamber-tools/lab/scenarios${query}`,
  );
  return labJson(capture, response, (v) => z.array(scenarioSchema).parse(v));
}

export async function readLabCommands(capture: OwnerCapture) {
  const response = await labRequest(capture, '/chamber-tools/lab/commands');
  return labJson(capture, response, (v) =>
    z
      .array(
        z.object({
          name: z.string(),
          params: z.string(),
          description: z.string(),
        }),
      )
      .parse(v),
  );
}

export async function openLabRun(
  capture: OwnerCapture,
  body: {
    scenarioId: string;
    scenarioVersion: number;
    lane: string;
    seed?: number;
  },
) {
  const response = await labRequest(capture, '/chamber-tools/lab/runs', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return labJson(capture, response, (v) => openResultSchema.parse(v));
}

export async function readLabRun(capture: OwnerCapture, runId: string) {
  const response = await labRequest(
    capture,
    `/chamber-tools/lab/runs/${runId}`,
  );
  return labJson(capture, response, (v) =>
    z
      .object({
        runId: z.string().uuid(),
        snapshot: openResultSchema.shape.snapshot,
        scenarioId: z.string(),
        scenarioVersion: z.number(),
        lastObservation: z.unknown(),
        lastDelta: z.unknown(),
        evidence: z.unknown().nullable(),
      })
      .parse(v),
  );
}

export async function submitLabCommand(
  capture: OwnerCapture,
  runId: string,
  commandId: string,
  body: unknown,
) {
  const response = await labRequest(
    capture,
    `/chamber-tools/lab/runs/${runId}/commands/${commandId}`,
    { method: 'PUT', body: JSON.stringify(body) },
  );
  return labJson(capture, response, (v) => v);
}

export async function replayLabRun(
  capture: OwnerCapture,
  runId: string,
  operationId: string,
) {
  const response = await labRequest(
    capture,
    `/chamber-tools/lab/runs/${runId}/replay/${operationId}`,
    { method: 'PUT' },
  );
  return labJson(capture, response, (v) => openResultSchema.parse(v));
}

export type LabScenario = z.infer<typeof scenarioSchema>;
export type LabOpenResult = z.infer<typeof openResultSchema>;
