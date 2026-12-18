/*
 * Story Play persistence (WVW-07 CHANGE "Relations", shared contracts
 * §1.1/§1.2/§2.1/§3.2/§4.1, WSP E2 §3, STOR-INV-1 §7.1). Every foreign key is
 * RESTRICT, except the content delta base, which is NO ACTION. Nothing is deleted.
 * Domain transitions (fence, ordinals, lock order, erasure) belong to the owning
 * operations; the constraints here fix shape, bounds and state.
 *
 * Privileges are NOT declared here: the T06 migration issues
 *   REVOKE UPDATE, DELETE ON story_play_content FROM game_runtime;
 *   GRANT UPDATE (encoding, base_digest, depth, chain_bytes, payload, erased_at, class)
 *     ON story_play_content TO game_runtime;
 * (no DELETE) and sets `payload` STORAGE EXTERNAL; see CHANGE "Relations".
 * `working_file.current_revision_seq` has no foreign key (revision rows reference
 * the file; the owning operation keeps the pointer valid under the set lock).
 */

export {
  ADMISSION_PURPOSES,
  ATTEMPT_START_STATES,
  ATTEMPT_STATUSES,
  COMMAND_KINDS,
  MAX_AT_HAND,
  OPENING_BLOCKS,
  PUBLICATION_DOCUMENT_ROLES,
  PUBLICATION_KINDS,
  PUBLICATION_PROVENANCES,
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayCommand,
  storyPublication,
  storyPublicationAtHand,
  storyPublicationDocument,
  type AdmissionPurpose,
  type AttemptStatus,
} from './gameplay.js';
export {
  WORKING_AREAS,
  WORKING_FILE_STATES,
  WORKING_REVISION_STATES,
  WORKING_SET_STATUSES,
  storyPlayWorkingRevision,
  storyRetainedDraft,
  workingFile,
  workingReceipt,
  workingSet,
} from './workspace.js';
export {
  STEP_STATUSES,
  TOOL_EFFECT_STATUSES,
  UNRESERVED_STEP_REASONS,
  storyPlayStep,
  storyPlayToolEffect,
} from './execution-records.js';
export {
  CONTENT_CLASSES,
  CONTENT_ENCODINGS,
  MAX_CONTENT_DEPTH,
  storyPlayContent,
} from './content.js';
export {
  storyDiagnosticAccess,
  storyDiagnosticDesignation,
} from './inspection.js';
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
