/*
 * Story Play persistence: every foreign key is RESTRICT; nothing is deleted. The tables are
 * public at `./db` for the migration registry.
 */

export {
  ATTEMPT_STATES,
  FAILURE_REASONS,
  MAX_DOCUMENTS_AT_HAND,
  NON_FINAL_ATTEMPT_STATES,
  STEP_KINDS,
  STEP_MODES,
  storyAttempt,
  storyChoice,
  storyPassage,
  storySetting,
  storyStep,
} from './progression.table.js';
export { TOOL_CALL_STATES, agentToolCall, agentTurn } from './agent.table.js';
export {
  storyInspectionAudit,
  storyWorkspaceRevision,
} from './record.table.js';
export {
  ILLUSTRATION_STATES,
  storyIllustration,
} from './illustration.table.js';
