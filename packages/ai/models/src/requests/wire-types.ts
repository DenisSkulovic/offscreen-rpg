import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';

export type RecipeId = 'direct.v1' | 'read-then-result.v1';

export type WirePhase = 'tool' | 'terminal';

export type PriorToolCall = {
  readonly id: string;
  readonly name: string;
  readonly inputJson: string;
};

export type WireComponentHashes = {
  readonly messages: string;
  readonly provider: string;
  readonly tools?: string;
  readonly response_format?: string;
};

export type PreparedWire = {
  readonly kind: 'prepared';
  readonly body: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly componentHashes: WireComponentHashes;
};

export type WireRefusalCode =
  | 'source-digest-mismatch'
  | 'recipe-unknown'
  | 'phase-recipe-mismatch'
  | 'prior-tool-call-required'
  | 'prior-tool-call-forbidden'
  | 'options-unknown-field'
  | 'options-forbidden-field'
  | 'options-provider-options-refused'
  | 'max-output-tokens-invalid'
  | 'response-format-invalid'
  | 'tool-choice-invalid'
  | 'tools-invalid'
  | 'headers-invalid'
  | 'prompt-invalid'
  | 'prior-tool-call-invalid'
  | 'file-part-refused'
  | 'provider-executed-refused'
  | 'provider-options-refused'
  | 'wire-too-large';

export type PrepareWireResult =
  | PreparedWire
  | { readonly kind: 'refused'; readonly code: WireRefusalCode };

export type PrepareWireInput = {
  readonly options: LanguageModelV4CallOptions;
  readonly phase: WirePhase;
  readonly recipe: RecipeId;
  readonly sourceDigest: string;
  readonly priorToolCall: PriorToolCall | null;
  readonly byteLimit: number;
};