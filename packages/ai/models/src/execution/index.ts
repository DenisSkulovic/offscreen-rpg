// Public `@offscreen/models/execution` entry (CONTRACT): the transport and the step invoker.
export { createTransport, TransportRefused } from './transport.js';
export type {
  GenerationScript,
  LiveTransportConfig,
  ScriptedTransportConfig,
  Transport,
  TransportBounds,
  TransportConfig,
  WireScript,
} from './transport.js';
export { createStepInvoker } from './step-invoker.js';
export type {
  PreparedWire,
  StepInvoker,
  StepInvokerConfig,
  StepRequest,
  StepTimeout,
} from './step-invoker.js';
export type {
  InvokeContext,
  StepEvidence,
  StepOutcome,
  StepTokens,
} from './invoke.js';
export type { SupplierCharge } from './supplier-charge.js';
export { chargeOf } from './charge.js';
export type { Charge, SupplierReply } from './charge.js';
export { openRouterRouting, quoteMicrousd } from './quote.js';
export type { QuoteBounds, UnitPrices } from './quote.js';

// Legacy, for Story Play's own step lane until it calls `invoke` (README, known gaps). Not part of the contract.
export { stepOperation } from './execute-generation.js';
export type {
  LaneNativeRequest,
  LaneNativeResult,
  StepOperationPorts,
} from './execute-generation.js';
export { createPreviewHandoff } from './preview-handoff.js';
export { lookupOpenRouterGeneration } from './openrouter-generation.js';
export type {
  OpenRouterGenerationLookupInput,
  OpenRouterGenerationReceipt,
} from './openrouter-generation.js';
export {
  createLiveExchangeReceipt,
  runtimeObservationAuthentic,
} from './live-receipt.js';
export type {
  LiveExchangeBinding,
  LiveExchangeReceipt,
  LiveExchangeReceiptBuilder,
  LiveReceiptMeasurement,
} from './live-receipt.js';
export { usdDecimalLexemesEqual } from './usd-decimal.js';
