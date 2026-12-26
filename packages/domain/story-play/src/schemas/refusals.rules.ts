import { type PreAdmissionRefusal, PROVING_STATUS } from './refusals.schema.js';

const STATUS: Readonly<Partial<Record<string, number>>> = PROVING_STATUS;

/**
 * Whether an answer proves that its command started nothing: a proving code at its own status
 * (SP-272). A caller that sent a start, choice or retry again does not take `not_found` for proof.
 */
export const provesNothingStarted = <
  T extends { readonly code: string; readonly status: number },
>(
  answer: T,
): answer is T & { readonly code: PreAdmissionRefusal } =>
  STATUS[answer.code] === answer.status;
