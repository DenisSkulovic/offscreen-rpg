// A message as a unit of the Worker: its identity and the trace it carries.
import { propagation, ROOT_CONTEXT, type Context } from '@opentelemetry/api';
import type {
  SourceIdentity,
  UnitIdentity,
} from '../observation/unit.types.js';
import { readAttempt } from './amqp-delivery.rules.js';
import type { QueueMessage } from './amqp.types.js';

/** The trace in a message's headers, or the root context, so that it starts a new trace. */
export function readMessageContext({ properties }: QueueMessage): Context {
  return propagation.extract(ROOT_CONTEXT, properties.headers ?? {});
}

export function toMessageUnitIdentity(
  source: SourceIdentity,
  unit: { readonly kind: string; readonly id: string },
  { properties }: QueueMessage,
): UnitIdentity {
  return {
    ...source,
    unitKind: unit.kind,
    unitId: unit.id,
    attempt: readAttempt(properties.headers),
  };
}
