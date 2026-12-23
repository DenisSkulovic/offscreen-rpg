// Specification: what the model is told about its tools (SP-229), read from the bytes of the
// provider request that Models' real step invoker prepares. Nothing is sent and no tool runs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type Schema, sentTools } from '../fixtures/model-tools.js';

/** The paths of the fields that carry no description. */
function undescribed(schema: Schema, at: string): string[] {
  return [
    ...Object.entries(schema.properties ?? {}).flatMap(([name, field]) => [
      ...((field.description ?? '') === '' ? [`${at}.${name}`] : []),
      ...undescribed(field, `${at}.${name}`),
    ]),
    ...(schema.items === undefined ? [] : undescribed(schema.items, at)),
    ...(schema.anyOf ?? []).flatMap((branch) => undescribed(branch, at)),
  ];
}

describe('the tool definitions the model receives', () => {
  it('SP-229 describes every field of every tool', async () => {
    const tools = await sentTools();
    assert.ok(tools.has('submit') && tools.has('library_read'));
    assert.deepEqual(
      [...tools.values()].flatMap((t) => [
        ...((t.description ?? '') === '' ? [t.name] : []),
        ...undescribed(t.parameters, t.name),
      ]),
      [],
    );
  });
});
