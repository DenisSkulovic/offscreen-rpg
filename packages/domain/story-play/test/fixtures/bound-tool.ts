import assert from 'node:assert/strict';
import type { StoryTool, ToolScope } from '../../src/tools/story-tool.types.js';

/** A turn's scope, for tools that only hand it on. */
export const toolScope: ToolScope = {
  attempt: {
    attemptId: 'attempt',
    storyId: 'story',
    stepId: 'step',
    base: 0,
    kind: 'opening',
    mode: 'scripted',
    actorId: 'actor',
    operationId: 'operation',
    executionRef: 'run-1',
    startedAt: new Date(0),
    capMicrousd: 1,
  },
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  filesRead: new Map(),
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted',
};

/** The one binding of a tool, and what a call of it with these arguments comes to. */
export async function bound(tool: StoryTool) {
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
