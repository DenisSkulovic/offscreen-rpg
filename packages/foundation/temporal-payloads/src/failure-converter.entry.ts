import { DefaultFailureConverter } from '@temporalio/common';

/**
 * Loaded by path into the Workflow bundle and the Worker, so it must stay free of Node imports.
 * The SDK reads the named export `failureConverter`.
 */
export const failureConverter = new DefaultFailureConverter({
  encodeCommonAttributes: true,
});
