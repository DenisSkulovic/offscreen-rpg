import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

/** A copy of `span` with only the `keys` attributes, and no events, links or status description. */
export function withOnly(
  keys: ReadonlySet<string>,
  span: ReadableSpan,
): ReadableSpan {
  const kept = Object.fromEntries(
    Object.entries(span.attributes).filter(([key]) => keys.has(key)),
  );
  return {
    name: span.name,
    kind: span.kind,
    spanContext: () => span.spanContext(),
    ...(span.parentSpanContext && {
      parentSpanContext: span.parentSpanContext,
    }),
    startTime: span.startTime,
    endTime: span.endTime,
    status: { code: span.status.code },
    attributes: kept,
    links: [],
    events: [],
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount:
      span.droppedAttributesCount +
      Object.keys(span.attributes).length -
      Object.keys(kept).length,
    droppedEventsCount: span.droppedEventsCount + span.events.length,
    droppedLinksCount: span.droppedLinksCount + span.links.length,
  };
}
