import assert from 'node:assert/strict';
import type {
  LibraryTool,
  LibraryToolScope,
} from '../../src/agent-tools/library-tools.types.js';

/** A scope for tools that only hand it on. */
export const toolScope: LibraryToolScope = {
  own: { collectionId: 'library', edition: 0 },
  references: [],
};

/** The one binding of a tool, and what a call of it with these arguments comes to. */
export async function bound(tool: LibraryTool) {
  const bindings = await tool.bind(toolScope);
  const [binding] = bindings;
  assert.ok(binding && bindings.length === 1);
  const call = async (input: object) => {
    const { outcome } = await binding.invoke(input, {
      effectKey: 'turn:e0',
      signal: new AbortController().signal,
    });
    return outcome;
  };
  return { binding, call };
}
