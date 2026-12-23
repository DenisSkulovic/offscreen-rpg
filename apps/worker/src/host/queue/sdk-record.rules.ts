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
  'target',
  'taskQueue',
  'workflowId',
  'workflowRunId',
  'workflowType',
]);

/** Logged through the SDK by a handler or a Workflow, whose words nobody has declared. */
const HANDLERS: ReadonlySet<unknown> = new Set(['activity', 'workflow']);
const GRPC_STATUS =
  /\bcode: (Cancelled|Unknown|InvalidArgument|DeadlineExceeded|NotFound|AlreadyExists|PermissionDenied|ResourceExhausted|FailedPrecondition|Aborted|OutOfRange|Unimplemented|Internal|Unavailable|DataLoss|Unauthenticated)\b/;

function grpcStatus(error: unknown): string | undefined {
  const text = error instanceof Error ? error.message : error;
  return typeof text === 'string' ? GRPC_STATUS.exec(text)?.[1] : undefined;
}

/**
 * What is written of a record, or nothing (WRK-35). The SDK puts an error's text after a colon in
 * its message; Temporal Core's messages have no fixed part, so its record says only that it is one.
 */
export function sdkRecord(
  message: string,
  fields: Readonly<Record<string, unknown>> = {},
): { message: string; fields: Record<string, unknown> } | undefined {
  if (HANDLERS.has(fields.sdkComponent)) {
    return undefined;
  }
  const [fixed = ''] = message.split(':', 1);
  const status = grpcStatus(fields.error);
  return {
    message: fields.sdkComponent === 'core' ? 'Temporal Core' : fixed,
    fields: {
      ...Object.fromEntries(
        Object.entries(fields).filter(([name]) => SDK_FIELDS.has(name)),
      ),
      ...(status !== undefined && { grpcStatus: status }),
    },
  };
}
