// Specification of a binding's descriptor and digest (AGT-40).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { z } from 'zod';
import type { LocalToolBinding } from '../tools/invocation.types.js';
import { toToolDescriptor } from './tool-descriptor.mapper.js';

const schema = z.strictObject({ key: z.string() });
const binding = (
  over: Partial<{
    description: string | undefined;
    kind: 'read' | 'write';
    inputSchema: z.ZodType;
  }> = {},
): LocalToolBinding => {
  const { kind = 'read', inputSchema = schema } = over;
  const description =
    'description' in over ? over.description : 'Synthetic base ping.';
  return {
    name: 'catalog_ping_v1',
    kind,
    definition: {
      inputSchema,
      ...(description === undefined ? {} : { description }),
    },
    invoke: () => Promise.reject(new Error('a descriptor runs nothing')),
  };
};
const describe = (tool: LocalToolBinding, version = '1.0.0') =>
  toToolDescriptor({ binding: tool, version });
const seen = (description: string) =>
  JSON.stringify({
    name: 'catalog_ping_v1',
    description,
    inputSchema: z.toJSONSchema(schema),
  });

test('AGT-40 AGT-118 a descriptor carries name, version, kind, model-visible bytes and the digest of version, kind and what the model sees', () => {
  const text = seen('Synthetic base ping, é.');
  assert.deepEqual(
    describe(binding({ description: 'Synthetic base ping, é.' })),
    {
      name: 'catalog_ping_v1',
      version: '1.0.0',
      kind: 'read',
      digest: createHash('sha256')
        .update(
          JSON.stringify({ version: '1.0.0', kind: 'read', descriptor: text }),
        )
        .digest('hex'),
      bytes: Buffer.byteLength(text),
    },
  );
});

test('AGT-40 changing the version, the description, the kind or the input schema changes the digest', () => {
  const { digest } = describe(binding());
  const others = [
    describe(binding(), '1.0.1'),
    describe(binding({ description: 'Different description.' })),
    describe(binding({ kind: 'write' })),
    describe(
      binding({
        inputSchema: z.strictObject({ key: z.string().max(10) }),
      }),
    ),
  ];
  for (const other of others) {
    assert.notEqual(other.digest, digest);
  }
});

test('AGT-40 AGT-118 a binding without a description is seen with an empty one', () => {
  assert.equal(
    describe(binding({ description: undefined })).bytes,
    Buffer.byteLength(seen('')),
  );
});
