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
} from '../../renewal/db/tables/progression.js';
export {
  DOCUMENT_CLASSES,
  TOOL_CALL_STATES,
  storyDocumentClass,
  storyInspectionAudit,
  storyModelCall,
  storyToolCall,
  storyWorkspaceRevision,
} from '../../renewal/db/tables/records.js';
export {
  MAX_TEXT_DEPTH,
  TEXT_ENCODINGS,
  storyText,
} from '../../renewal/db/tables/text.js';
