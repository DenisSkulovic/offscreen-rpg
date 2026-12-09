// Public `@offscreen/models/execution` entry: the guarded generation lane, the stream guard and the native mapping helpers.
export { openProposalLane, stepOperation } from './execute-generation.js';
export type {
  GenerationClock,
  GenerationPolicy,
  LaneAttempt,
  LaneBinding,
  LaneCost,
  LaneDenial,
  LaneExecutor,
  LaneJson,
  LaneNativeRequest,
  LaneNativeResult,
  LaneTokens,
  LaneObservation,
  LanePart,
  LaneProposalCall,
  LaneQuantity,
  LaneStepObservation,
  LaneStepRequest,
  LaneToolCall,
  ProposalLaneOpen,
  ProposalLanePorts,
  StepOperationPorts,
} from './execute-generation.js';
export {
  costFromMetadata,
  laneContent,
  laneToolCalls,
  quantityFromUsage,
  tokensFromUsage,
} from './native-mapping.js';
export { createPreviewHandoff } from './preview-handoff.js';
export type {
  PreviewHandoff,
  PreviewHandoffOptions,
} from './preview-handoff.js';
export type { PreviewChunk } from './execute-generation.js';
export { createStreamGuard, StreamGuardError } from './stream-guard.js';
export type {
  StreamGuard,
  StreamGuardCaps,
  StreamGuardReason,
  StreamGuardState,
} from './stream-guard.js';
export {
  createTransport,
  TransportRefused,
  WireCaptured,
} from './transport.js';
export type {
  LiveTransportConfig,
  ScriptedTransportConfig,
  SendContext,
  Transport,
  TransportBounds,
  TransportConfig,
  TransportRefusal,
  WireCapture,
} from './transport.js';
export {
  createStepInvoker,
  invokeStepOnModel,
  nativeFailure,
} from './step-invoker.js';
export {
  lookupOpenRouterGeneration,
  openRouterMetadataProviderMatchesRoute,
  OPENROUTER_GENERATION_ENDPOINT,
  parseOpenRouterGenerationBody,
  RECOGNIZED_OPENROUTER_TERMINAL_FINISH_REASONS,
} from './openrouter-generation.js';
export type {
  NativeTokenCounts,
  OpenRouterGenerationExpectation,
  OpenRouterGenerationLookupConfig,
  OpenRouterGenerationLookupInput,
  OpenRouterGenerationReceipt,
  RecognizedOpenRouterTerminalFinishReason,
} from './openrouter-generation.js';
export {
  createLiveExchangeReceipt,
  runtimeEvidenceDigest,
  runtimeObservationAuthentic,
} from './live-receipt.js';
export type {
  LiveExchangeBinding,
  LiveExchangeReceipt,
  LiveExchangeReceiptBuilder,
  LiveIdentityConflict,
  LiveReceiptClassification,
  LiveReceiptMeasurement,
  LiveRuntimeEvidenceCorrelation,
  LiveRuntimeObservationRegistration,
  LiveSupplierFinality,
  RuntimeObservationCommitment,
} from './live-receipt.js';
export {
  validateUsdDecimalLexeme,
  usdDecimalLexemesEqual,
  DecimalLexemeError,
} from './usd-decimal.js';
export type {
  PreparedWire,
  StepContext,
  StepInvoker,
  StepInvokerConfig,
  StepRequest,
  StepResultMapped,
} from './step-invoker.js';
