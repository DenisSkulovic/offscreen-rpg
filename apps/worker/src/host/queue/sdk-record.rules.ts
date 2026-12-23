/** What a record of the Temporal SDK says about its unit or worker, never what the unit carried. */
const SDK_FIELDS: ReadonlySet<string> = new Set([
  'activityId',
  'activityType',
  'attempt',
  'durationMs',
  'isLocal',
  'namespace',
  'runId',
  'state',
  'taskQueue',
  'workflowId',
  'workflowRunId',
  'workflowType',
]);

/** The SDK puts an error's text after a colon in its message, and the error itself in the fields (WRK-35). */
export function sdkRecord(
  message: string,
  fields: Readonly<Record<string, unknown>> = {},
): { message: string; fields: Record<string, unknown> } {
  const [fixed = ''] = message.split(':', 1);
  return {
    message: fixed,
    fields: Object.fromEntries(
      Object.entries(fields).filter(([name]) => SDK_FIELDS.has(name)),
    ),
  };
}
