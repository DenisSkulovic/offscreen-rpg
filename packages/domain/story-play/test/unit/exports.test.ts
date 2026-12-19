import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as api1 from '@offscreen/story-play';
import * as api2 from '@offscreen/story-play/commands';
import * as api3 from '@offscreen/story-play/execution';
import * as api4 from '@offscreen/story-play/activities';
import * as api5 from '@offscreen/story-play/workflows';
import * as api6 from '@offscreen/story-play/db';
import * as api7 from '@offscreen/story-play/reads';
import * as api8 from '@offscreen/story-play/schemas';
import * as api9 from '@offscreen/story-play/progress';
import * as api10 from '@offscreen/story-play/inspection';
import * as api11 from '@offscreen/story-play/worker';

// The compiled CommonJS interop adds `default`; it is not a declared export.
const names = (api: object): string[] =>
  Object.keys(api)
    .filter((name) => name !== 'default')
    .sort();

test('SP-1 @offscreen/story-play exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api1), [
    'offscreenDeploymentSchema',
    'publishPreparedOpening',
    'readArchiveDocument',
    'readArchiveDocuments',
    'readDocumentHistory',
    'verifyPreparedRelease',
  ]);
});

test('SP-2 @offscreen/story-play/commands exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api2), [
    'AdmissionRefused',
    'STORY_PLAY_LIVE_ADMISSION_REFUSALS',
    'admitDecision',
    'admitOpeningStart',
    'admitRetry',
    'commandQuoteSchema',
    'effectiveSelectionSchema',
    'launchInputSchema',
    'launchSelectionSchema',
    'launchStory',
    'quoteCommand',
    'quoteLaunch',
    'quoteTtlSecondsSchema',
    'readLaunchStatus',
    'readOperationStatus',
  ]);
});

test('SP-3 @offscreen/story-play/execution exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api3), [
    'LIVE_OPENROUTER_CHAT_ENDPOINT',
    'LIVE_OPENROUTER_NATIVE_ROUTING',
    'LIVE_ROUTE_DIGEST_RESTRICTIONS',
    'LIVE_ROUTE_FINANCIAL_POLICY',
    'WRITER_EXECUTION',
    'composeStoryPlayAuthorities',
    'ensureReconcileSchedule',
    'microusdPerMillionTokensToUsd',
    'openRouterProviderRouting',
    'requirePolicyForMode',
    'scriptedSelectionAllowed',
    'startAdmitted',
    'storyPlayRuntime',
    'writerAdmissionPolicy',
    'writerRouteConfigurationSchema',
    'writerRoutesConfigurationSchema',
  ]);
});

test('SP-4 @offscreen/story-play/activities exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api4), ['createActivities', 'storyTraceVocabulary']);
});

test('SP-5 @offscreen/story-play/workflows exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api5), ['attemptWorkflow', 'reconcileWorkflow']);
});

test('SP-6 @offscreen/story-play/db exports exactly its declared runtime names, legacy and renewal', () => {
  assert.deepEqual(names(api6), [
    'ADMISSION_PURPOSES',
    'ATTEMPT_START_STATES',
    'ATTEMPT_STATES',
    'ATTEMPT_STATUSES',
    'COMMAND_KINDS',
    'CONTENT_CLASSES',
    'CONTENT_ENCODINGS',
    'DOCUMENT_CLASSES',
    'FAILURE_REASONS',
    'MAX_AT_HAND',
    'MAX_CONTENT_DEPTH',
    'MAX_DOCUMENTS_AT_HAND',
    'MAX_TEXT_DEPTH',
    'NON_FINAL_ATTEMPT_STATES',
    'OPENING_BLOCKS',
    'PUBLICATION_DOCUMENT_ROLES',
    'PUBLICATION_KINDS',
    'PUBLICATION_PROVENANCES',
    'STEP_KINDS',
    'STEP_MODES',
    'STEP_STATUSES',
    'TEXT_ENCODINGS',
    'TOOL_CALL_STATES',
    'TOOL_EFFECT_STATUSES',
    'UNRESERVED_STEP_REASONS',
    'WORKING_AREAS',
    'WORKING_FILE_STATES',
    'WORKING_REVISION_STATES',
    'WORKING_SET_STATUSES',
    'storyAttempt',
    'storyChoice',
    'storyDiagnosticAccess',
    'storyDiagnosticDesignation',
    'storyDocumentClass',
    'storyInspectionAudit',
    'storyModelCall',
    'storyPassage',
    'storyPlayAdmission',
    'storyPlayAttempt',
    'storyPlayCommand',
    'storyPlayContent',
    'storyPlayStep',
    'storyPlayToolEffect',
    'storyPlayWorkingRevision',
    'storyPublication',
    'storyPublicationAtHand',
    'storyPublicationDocument',
    'storyRetainedDraft',
    'storySetting',
    'storyStep',
    'storyText',
    'storyToolCall',
    'storyWorkspaceRevision',
    'workingFile',
    'workingReceipt',
    'workingSet',
  ]);
});

test('SP-7 @offscreen/story-play/reads exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api7), [
    'StoryReadRefusal',
    'listPublications',
    'listStories',
    'readHome',
    'readPublication',
    'readStoryView',
  ]);
});

test('SP-8 @offscreen/story-play/schemas exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api8), [
    'ARCHIVE_HISTORY_PAGE_MAX',
    'ATTEMPT_EXPENSE_ROWS_MAX',
    'HOME_LAUNCHES_MAX',
    'INSPECTION_EVENTS_MAX',
    'INSPECTION_PAGE_BYTES',
    'OPENING_POLICIES',
    'PUBLICATIONS_PAGE_MAX',
    'PUBLICATION_CHANGES_MAX',
    'WORKBENCH_ATTEMPTS_MAX',
    'archiveDocumentQuerySchema',
    'archiveDocumentSchema',
    'archiveHistoryQuerySchema',
    'archiveHistorySchema',
    'archivePageSchema',
    'archiveQuerySchema',
    'attemptEventsPageSchema',
    'attemptEventsQuerySchema',
    'attemptExpensePageSchema',
    'attemptExpenseQuerySchema',
    'attemptExpenseRowSchema',
    'catalogueExperiencesSchema',
    'catalogueProfilesSchema',
    'catalogueTemplatesSchema',
    'commandQuoteResponseSchema',
    'commandQuoteSchema',
    'commandReceiptSchema',
    'creativeOptionsSchema',
    'decisionRequestSchema',
    'devCursorPattern',
    'devEventSchema',
    'effectiveSelectionSchema',
    'executionModeSchema',
    'homeLaunchSchema',
    'homeViewSchema',
    'inspectionAttemptStatusSchema',
    'inspectionCoverageSchema',
    'inspectionEffectSchema',
    'inspectionEffectStatusSchema',
    'inspectionPurposeSchema',
    'inspectionStepSchema',
    'inspectionStepStatusSchema',
    'launchPhaseSchema',
    'launchQuoteRequestSchema',
    'launchQuoteResponseSchema',
    'launchReceiptSchema',
    'launchRequestSchema',
    'launchSelectionSchema',
    'launchViewSchema',
    'microusdSchema',
    'openingStartRequestSchema',
    'operationStateSchema',
    'operationViewSchema',
    'phaseCapsSchema',
    'playerEventSchema',
    'playerPhaseSchema',
    'problemSchema',
    'publicationChangeSchema',
    'publicationChangesPageSchema',
    'publicationChangesQuerySchema',
    'publicationPageSchema',
    'publicationSchema',
    'publicationSequenceSchema',
    'publicationsQuerySchema',
    'quoteTokenSchema',
    'retryOfferSchema',
    'retryRequestSchema',
    'starterPinSchema',
    'storyPageSchema',
    'storySummarySchema',
    'storyViewSchema',
    'workbenchAttemptSchema',
    'workbenchContextSchema',
    'workbenchQuerySchema',
    'workbenchSchema',
  ]);
});

test('SP-9 @offscreen/story-play/progress exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api9), [
    'PLAYER_STREAM_LIMITS',
    'PlayerStreamLimitError',
    'createHintPublisher',
    'createStreamLimits',
    'hintChannel',
    'openPlayerStream',
    'readPlayerPhase',
  ]);
});

test('SP-10 @offscreen/story-play/inspection exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api10), [
    'AuditUnavailable',
    'DEV_STREAM_LIMITS',
    'createPreviewDisclosure',
    'createPreviewPublisher',
    'devCapabilities',
    'devChannel',
    'inspectionConfigSchema',
    'inspectionLaunchDeps',
    'installPreviewPublisher',
    'listAttemptEvents',
    'openDevStream',
    'readAttemptExpense',
    'readDevEvents',
    'readPublicationChanges',
    'readWorkbench',
  ]);
});

test('SP-11 @offscreen/story-play/worker exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api11), [
    'STORY_RECOVERY_SCHEDULE_ID',
    'attemptWorkflowsPath',
    'createAttemptActivities',
    'createRecoveryActivities',
    'ensureRecoverySchedule',
    'lookupExecutionWith',
    'startAttemptWith',
    'storyAttemptWorkflowId',
  ]);
});
