// The `./db` entry. Until SPR-05 it exports the legacy tables; the new tables join them.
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
} from '../../legacy/db/tables/gameplay.js';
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
} from '../../legacy/db/tables/workspace.js';
export {
  STEP_STATUSES,
  TOOL_EFFECT_STATUSES,
  UNRESERVED_STEP_REASONS,
  storyPlayStep,
  storyPlayToolEffect,
} from '../../legacy/db/tables/execution-records.js';
export {
  CONTENT_CLASSES,
  CONTENT_ENCODINGS,
  MAX_CONTENT_DEPTH,
  storyPlayContent,
} from '../../legacy/db/tables/content.js';
export {
  storyDiagnosticAccess,
  storyDiagnosticDesignation,
} from '../../legacy/db/tables/inspection.js';
