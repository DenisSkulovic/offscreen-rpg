import { createHash } from 'node:crypto';
import {
  wireRequestSchema,
  wireSettingsSchema,
  wireToolSchema,
} from './wire-inputs.schema.js';
import type { WireInputs } from './step.types.js';

/** What the bytes of a request hold, read from those bytes alone (MOD-189 to MOD-193). */
export function toWireInputs(bytes: Uint8Array): WireInputs {
  const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
  const request = wireRequestSchema.parse(body);
  return {
    model: request.model,
    tools: (request.tools ?? []).map((sent) => ({
      name: wireToolSchema.parse(sent).function.name,
      digest: toDigest(sent),
    })),
    ...(request.response_format !== undefined && {
      output: toDigest(request.response_format),
    }),
    settings: wireSettingsSchema.parse(body),
  };
}

/** Serializing a parsed member again gives the characters that it has in the bytes. */
function toDigest(member: unknown): string {
  return createHash('sha256').update(JSON.stringify(member)).digest('hex');
}
