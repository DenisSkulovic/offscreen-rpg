import type { SettingsIssue } from '../configuration/creative-settings.js';

/** Business outcomes are values; only unexpected failures throw. */
/** What a creation found unavailable (STY-5): the profile, or a reference by its request position. */
export type NotAvailableSubject =
  | { readonly kind: 'profile' }
  | { readonly kind: 'reference'; readonly position: number };
export interface NotAvailable {
  readonly kind: 'not-available';
  /** Named only by a creation refused for its profile or a reference. */
  readonly subject?: NotAvailableSubject;
}
export interface CopyFirst {
  readonly kind: 'copy-first';
}
export interface OperationConflict {
  readonly kind: 'operation-conflict';
}
export interface InvalidInput {
  readonly kind: 'invalid-input';
  readonly issues: readonly string[];
}
export interface InvalidSettings {
  readonly kind: 'invalid-settings';
  readonly issues: readonly SettingsIssue[];
}
interface StaleRevision {
  readonly kind: 'stale-revision';
  readonly currentRevision: number;
}

export const NOT_AVAILABLE: NotAvailable = { kind: 'not-available' };
export const PROFILE_NOT_AVAILABLE: NotAvailable = {
  kind: 'not-available',
  subject: { kind: 'profile' },
};
export const refUnavailable = (position: number): NotAvailable => ({
  kind: 'not-available',
  subject: { kind: 'reference', position },
});
export const COPY_FIRST: CopyFirst = { kind: 'copy-first' };
export const OPERATION_CONFLICT: OperationConflict = {
  kind: 'operation-conflict',
};

export type Refusal = NotAvailable | CopyFirst | OperationConflict;

export type CreateStoryResult =
  | {
      readonly kind: 'created';
      readonly storyId: string;
      readonly configurationRevision: number;
      readonly replayed: boolean;
    }
  | Refusal
  | InvalidInput
  | InvalidSettings;

export type SaveConfigurationResult =
  | {
      readonly kind: 'saved';
      readonly storyId: string;
      readonly configurationRevision: number;
      readonly replayed: boolean;
    }
  | Refusal
  | StaleRevision
  | InvalidInput
  | InvalidSettings;

/**
 * Thrown by `createStoryInTransaction` for every refusal after a provisional write,
 * so a caller-owned transaction aborts completely. `createStory` converts it to a value.
 */
export class StoryCreationRefused extends Error {
  constructor(readonly outcome: Refusal) {
    super(outcome.kind);
    this.name = 'StoryCreationRefused';
  }
}
