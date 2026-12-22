// The content-free spans of an attempt (SP-223): the run of its turn and each tool call in it.
// Model calls report themselves (MEX-53) as children. The OpenTelemetry API is a no-op without an
// SDK, so an attempt runs the same with telemetry off.
import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type {
  ToolInvocation,
  ToolOutcome,
  TurnCode,
} from '@offscreen/agents/turn';
import type { RunningAttempt } from '../writing-a-passage/running-attempt.types.js';

const SCOPE = 'offscreen.story-play';

/** What every span of an attempt is found by (SP-225). */
export const attemptIdentity = (context: RunningAttempt) => ({
  'offscreen.story.id': context.storyId,
  'offscreen.story.attempt.id': context.attemptId,
});

/** How one run of the turn ended, for its span. */
export interface RunEnd {
  readonly outcome: 'published' | 'failed' | 'left';
  readonly reason?: string | undefined;
  readonly turnCode?: TurnCode | undefined;
}

/** Runs one call of the callback inside a span, which it always ends. */
function inSpan<T>(
  name: string,
  attributes: Record<string, string | number>,
  run: (span: Span) => Promise<T>,
): Promise<T> {
  return trace
    .getTracer(SCOPE)
    .startActiveSpan(name, { attributes }, async (span) => {
      try {
        return await run(span);
      } finally {
        span.end();
      }
    });
}

const errored = (span: Span) => {
  span.setStatus({ code: SpanStatusCode.ERROR });
};

export function traceRun<T extends RunEnd>(
  context: RunningAttempt,
  run: () => Promise<T>,
): Promise<T> {
  const attributes = {
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.agent.name': 'storyteller',
    ...attemptIdentity(context),
    'offscreen.story.step.kind': context.kind,
    'offscreen.story.mode': context.mode,
  };
  return inSpan('invoke_agent storyteller', attributes, async (span) => {
    let end: RunEnd | undefined;
    try {
      const ran = await run();
      end = ran;
      return ran;
    } finally {
      const outcome = end?.outcome ?? 'interrupted';
      span.setAttributes({
        'offscreen.story.attempt.outcome': outcome,
        ...(end?.reason !== undefined && {
          'offscreen.story.attempt.reason': end.reason,
        }),
        ...(end?.turnCode !== undefined && {
          'offscreen.story.turn.code': end.turnCode,
        }),
      });
      if (outcome !== 'published' && outcome !== 'left') {
        errored(span);
      }
    }
  });
}

/** A call Agents refused without invoking it (SP-226). */
export function traceRefused(
  context: RunningAttempt,
  refused: { readonly ordinal: number; readonly code: string },
  name: string,
): void {
  const span = trace.getTracer(SCOPE).startSpan(`execute_tool ${name}`, {
    attributes: {
      ...attemptIdentity(context),
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': name,
      'offscreen.tool.ordinal': refused.ordinal,
      'offscreen.tool.outcome': 'recoverable',
      'error.type': refused.code,
    },
  });
  errored(span);
  span.end();
}

/** One tool call of the turn; a name the model made up is never written. */
export function traceTool(
  context: RunningAttempt,
  call: ToolInvocation,
  bound: boolean,
  invoke: () => Promise<ToolOutcome>,
): Promise<ToolOutcome> {
  const name = bound ? call.toolName : 'unknown';
  const attributes = {
    ...attemptIdentity(context),
    'gen_ai.operation.name': 'execute_tool',
    'gen_ai.tool.name': name,
    'offscreen.tool.ordinal': call.ordinal,
  };
  return inSpan(`execute_tool ${name}`, attributes, async (span) => {
    let outcome: ToolOutcome | undefined;
    try {
      outcome = await invoke();
      return outcome;
    } finally {
      // A tool port that throws leaves its effect unknown (AGT-18).
      span.setAttributes({
        'offscreen.tool.outcome': outcome?.kind ?? 'unknown',
        ...(outcome !== undefined &&
          'code' in outcome && { 'error.type': outcome.code }),
      });
      if (outcome?.kind !== 'ok') {
        errored(span);
      }
    }
  });
}
