export type {
  AgentDefinitionV1,
  MissionOutcomeV1,
  MissionV1,
} from './missions/contracts.js';

export type {
  TypedExecutionBindings,
  TypedMissionOutcomeV1,
  TypedMissionV1,
} from './missions/typed-contracts.js';

export { typedMissionWorkflowId } from './missions/typed-contracts.js';

/** E1 Workflow identity derived from a mission id. AC04 validates the id. */
export function missionWorkflowId(missionId: string): string {
  return `agent-core-e1-${missionId}`;
}
