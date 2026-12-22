/** SP-224: the most input one call of a tool that takes text may hold. */
export const CALL_INPUT_BYTES = 256 * 1024;
/** SP-224: the most tool calls one model step may propose. */
export const CALLS_PER_STEP = 16;
/** SP-224: replies without a tool call that are reminded before the turn finishes. */
export const TEXT_REMINDERS = 2;
/** SP-226: the most of a document or passage one read gives, in UTF-16 code units. */
export const READ_PAGE_UNITS = 10_000;
