/** SP-230: the most input one call of a tool that takes text may hold. */
export const CALL_INPUT_BYTES = 256 * 1024;
/** SP-230: what counts towards it, in the words the tools state. */
export const CALL_INPUT_COUNTS = 'path and text included';
/** SP-288: the most input of a call that names paths and takes no text. */
export const PATHS_INPUT_BYTES = 16 * 1024;
/** SP-289: the most tool calls one model step may propose. */
export const CALLS_PER_STEP = 16;
/** SP-289: replies without a tool call that are reminded before the turn finishes. */
export const TEXT_REMINDERS = 2;
/** SP-232: the most of a document or passage one read gives, in UTF-16 code units. */
export const READ_PAGE_UNITS = 10_000;
