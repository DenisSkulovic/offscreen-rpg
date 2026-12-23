import type { RefusalCode } from '../schemas/refusals.schema.js';
import type { Microusd } from '../schemas/shapes.schema.js';

export type Mode = 'live' | 'scripted';
export type StepKind = 'opening' | 'continuation';

export interface StepPolicy {
  readonly cap: Microusd;
  readonly steps: number;
  readonly toolCalls: number;
  readonly tokens: number;
  readonly deadlineMs: number;
}
export interface ExecutionPolicy {
  readonly opening: Readonly<Record<Mode, StepPolicy>>;
  readonly continuation: Readonly<Record<Mode, StepPolicy>>;
}

export interface Actor {
  readonly userId: string;
}

export type Refusal =
  | {
      readonly refused: Exclude<RefusalCode, 'maximum_changed'>;
    }
  | { readonly refused: 'maximum_changed'; readonly maximum: Microusd };
export type Result<T> = T | Refusal;

/** What is not there, or is not the actor's to see: one answer for both. */
export const NOT_FOUND: Refusal = { refused: 'not_found' };

/** One page of a list, with the cursor of the rest while more remains. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}
