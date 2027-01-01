// The descriptor of one tool: what the model can see, and its kind.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LocalToolBinding } from '../tools/invocation.types.js';
import type { ToolDescriptor } from '../definition/definition.types.js';

const encoder = new TextEncoder();

export function toToolDescriptor(binding: LocalToolBinding): ToolDescriptor {
  const { description, inputSchema } = binding.definition;
  const descriptor = JSON.stringify({
    name: binding.name,
    description: description ?? '',
    inputSchema: z.toJSONSchema(inputSchema),
  });
  return {
    name: binding.name,
    kind: binding.kind,
    digest: createHash('sha256')
      .update(JSON.stringify({ kind: binding.kind, descriptor }))
      .digest('hex'),
    bytes: encoder.encode(descriptor).length,
  };
}
