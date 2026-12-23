// The types of the task's model context (AGT-21 to AGT-25, AGT-74). Types only from `ai`.
import type { ModelMessage } from 'ai';

export type ContextCaps = Readonly<{
  /** Instructions, UTF-8 bytes. */
  instructionsBytes: number;
  /** The task input, UTF-8 bytes. */
  inputBytes: number;
  /** One step's serialized `{ instructions, messages }`. */
  stepBytes: number;
  callIdBytes: number;
  /** Depth and node count of every JSON value in the context. */
  jsonDepth: number;
  jsonNodes: number;
}>;

export type ContextRefusalCode =
  'invalid-input' | 'caps-invalid' | 'text-too-large' | 'invalid-unicode';

export type ContextResult<T> =
  { ok: true; value: T } | { ok: false; code: ContextRefusalCode };

export type ModelContextInput = Readonly<{
  instructions: string;
  userInput: string;
  /** Lower-only overrides of `CONTEXT_CAPS`. */
  caps?: Partial<ContextCaps>;
}>;

export type ModelContext = Readonly<{
  instructions: string;
  messages: ModelMessage[];
}>;

/** Why messages cannot join the context: over a cap, or not acceptable at all. */
export type Rejection = 'limit' | 'incompatible';
