// One child span around each operation worth seeing inside a request trace. It says how long
// the operation took and whether it returned or threw, and nothing else.
//
// Loaded before telemetry starts, so it must not import Pino or a framework.
import { SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';

export const OPERATION_SCOPE = 'offscreen.api.operations';

/** Every operation span name. The Collector keeps a second copy of this list. */
export const OPERATION_NAMES = [
  'auth.verify_session',
  'story.quote_launch',
  'story.quote_command',
  'story.launch',
  'story.admit_decision',
  'story.admit_opening_start',
  'story.admit_retry',
  'story.read_launch_status',
  'story.read_operation_status',
  'story.read_view',
  'story.list_publications',
  'story.read_publication',
  'story.read_home',
  'story.list',
  'story.request_attempt_start',
] as const;
export type OperationName = (typeof OPERATION_NAMES)[number];

/** False with tracing off, outside a request, and once the request's span has ended. */
function insideRecordingSpan(): boolean {
  try {
    return trace.getActiveSpan()?.isRecording() === true;
  } catch {
    return false;
  }
}

function end(span: Span, outcome: 'returned' | 'threw') {
  try {
    span.setAttribute('offscreen.operation.outcome', outcome);
    // No description and no exception: either could carry operation or error content.
    if (outcome === 'threw') {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    span.end();
  } catch {
    // A telemetry fault never changes what the operation returned or threw.
  }
}

async function endWhenSettled<T>(
  span: Span,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    const result = await operation();
    end(span, 'returned');
    return result;
  } catch (error) {
    end(span, 'threw');
    throw error;
  }
}

/**
 * Calls `operation` once, inside a child span of the current request when there is one.
 * `returned` means the call returned, not that it succeeded at its job: a refusal that is
 * returned as a value is `returned` too.
 */
export function traceOperation<T>(
  name: OperationName,
  operation: () => Promise<T>,
): Promise<T> {
  if (!insideRecordingSpan()) {
    return operation();
  }
  let running: Promise<T> | undefined;
  try {
    trace
      .getTracer(OPERATION_SCOPE)
      .startActiveSpan(name, { kind: SpanKind.INTERNAL }, (span) => {
        running = endWhenSettled(span, operation);
      });
  } catch {
    // Tracing failed; `running` says whether the operation was already called.
  }
  return running ?? operation();
}
