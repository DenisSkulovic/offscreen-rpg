/** Pure storyteller-developer v1 profile. No Temporal, Node or SDK imports. */
import type { AgentDefinitionV1, MissionV1 } from '@offscreen/agent-core';

export const DEFINITION_ID = 'storyteller-developer';
export const MODEL_ID = 'storyteller-synthetic-v1';
export const INPUT_LIMIT = 4096;
export const COMPLETED_TEXT = '[synthetic] Hello, traveller.';
export const INSTRUCTIONS =
  "Respond to the developer's text as a fictional storyteller. Do not invoke tools or claim to change game state.";

export const DEFINITION: AgentDefinitionV1 = Object.freeze({
  id: DEFINITION_ID,
  version: 1,
  instructions: INSTRUCTIONS,
  toolNames: Object.freeze([] as string[]),
});

export type StorytellerResultV1 =
  | { status: 'completed'; text: string; steps: 1; toolCalls: 0 }
  | { status: 'denied'; code: string; steps: 0; toolCalls: 0 };

const PROFILE_KEYS = [
  'version',
  'missionId',
  'definitionId',
  'definitionVersion',
  'input',
  'requestedTools',
  'maxSteps',
] as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DENIAL_CODE = /^[a-z][a-z0-9-]{0,63}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

export function isValidInput(input: unknown): input is string {
  return (
    typeof input === 'string' &&
    input.length <= INPUT_LIMIT &&
    input.trim().length > 0
  );
}

/** Exact seven-key profile check. Returns a fresh copy or null. */
export function parseMission(raw: unknown): MissionV1 | null {
  if (!isPlainObject(raw) || !hasExactKeys(raw, PROFILE_KEYS)) return null;
  if (raw.version !== 1) return null;
  if (typeof raw.missionId !== 'string' || !UUID_V4.test(raw.missionId)) {
    return null;
  }
  if (raw.definitionId !== DEFINITION_ID) return null;
  if (raw.definitionVersion !== 1) return null;
  if (!isValidInput(raw.input)) return null;
  if (!Array.isArray(raw.requestedTools) || raw.requestedTools.length !== 0) {
    return null;
  }
  if (raw.maxSteps !== 1) return null;
  return {
    version: 1,
    missionId: raw.missionId,
    definitionId: DEFINITION_ID,
    definitionVersion: 1,
    input: raw.input,
    requestedTools: [],
    maxSteps: 1,
  };
}

/** Build the canonical mission for a caller-supplied UUID and input. */
export function createMission(uuid: string, input: string): MissionV1 {
  const mission = parseMission({
    version: 1,
    missionId: uuid,
    definitionId: DEFINITION_ID,
    definitionVersion: 1,
    input,
    requestedTools: [],
    maxSteps: 1,
  });
  if (mission === null) throw new Error('invalid-mission');
  return mission;
}

export function deniedResult(code: string): StorytellerResultV1 {
  return { status: 'denied', code, steps: 0, toolCalls: 0 };
}

/** Exact-shape validation of a workflow result. Returns a copy or null. */
export function parseResult(raw: unknown): StorytellerResultV1 | null {
  if (!isPlainObject(raw)) return null;
  if (raw.status === 'completed') {
    if (
      !hasExactKeys(raw, ['status', 'text', 'steps', 'toolCalls']) ||
      raw.text !== COMPLETED_TEXT ||
      raw.steps !== 1 ||
      raw.toolCalls !== 0
    ) {
      return null;
    }
    return { status: 'completed', text: COMPLETED_TEXT, steps: 1, toolCalls: 0 };
  }
  if (raw.status === 'denied') {
    if (
      !hasExactKeys(raw, ['status', 'code', 'steps', 'toolCalls']) ||
      typeof raw.code !== 'string' ||
      !DENIAL_CODE.test(raw.code) ||
      raw.steps !== 0 ||
      raw.toolCalls !== 0
    ) {
      return null;
    }
    return deniedResult(raw.code);
  }
  return null;
}
