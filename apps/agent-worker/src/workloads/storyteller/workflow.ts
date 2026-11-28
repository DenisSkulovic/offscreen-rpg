/** Workflow entry. Workflow-safe: no Node, network or fixture imports. */
import { missionWorkflowId, type MissionOutcomeV1 } from '@offscreen/agent-core';
import { executeMission } from '@offscreen/agent-core/workflow';
import { workflowInfo } from '@temporalio/workflow';
import {
  DEFINITION,
  MODEL_ID,
  deniedResult,
  parseMission,
} from './profile.js';

const DEFINITIONS = Object.freeze([DEFINITION]);
const CAPABILITIES = Object.freeze([]);

async function refuseDispatch(): Promise<string> {
  throw new Error('tool-not-allowed');
}

export async function storytellerDeveloperMissionV1(
  raw: unknown,
): Promise<MissionOutcomeV1> {
  const mission = parseMission(raw);
  if (mission === null) return deniedResult('invalid-mission');
  if (workflowInfo().workflowId !== missionWorkflowId(mission.missionId)) {
    return deniedResult('workflow-id-mismatch');
  }
  return executeMission(mission, {
    definitions: DEFINITIONS,
    capabilities: CAPABILITIES,
    modelId: MODEL_ID,
    dispatch: refuseDispatch,
  });
}
