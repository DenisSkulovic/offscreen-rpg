import type { AdmissionRefusalCode } from './admission-refusal-codes.js';

export type {
  AdmissionRefusalCode,
  StoryPlayLiveAdmissionRefusalCode,
} from './admission-refusal-codes.js';
export {
  STORY_PLAY_LIVE_ADMISSION_REFUSALS,
  eligibilityRefusalCode,
  fundingRefusalCode,
  storyCreationRefusalCode,
  usageRefusalCode,
} from './admission-refusal-codes.js';

/** Thrown inside a transaction body so that every write rolls back. Has no `code` member:
 * `financeTransaction` would take that for a database failure. */
export class AdmissionRefused extends Error {
  constructor(readonly refusal: AdmissionRefusalCode) {
    super(`admission refused: ${refusal}`);
    this.name = 'AdmissionRefused';
  }
}

/** Refuses the command in progress; the transaction rolls back. */
export const refuse = (code: AdmissionRefusalCode): never => {
  throw new AdmissionRefused(code);
};

export interface Refused {
  readonly status: 'refused';
  /** A launch code, or the funding refusal's own reason. */
  readonly code: AdmissionRefusalCode;
}

export interface Unknown {
  /** The transaction body completed and COMMIT was not acknowledged: read the status. */
  readonly status: 'commitUnknown';
}

export const refused = (code: AdmissionRefusalCode): Refused => ({
  status: 'refused',
  code,
});
