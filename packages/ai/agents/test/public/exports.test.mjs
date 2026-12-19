import assert from 'node:assert/strict';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('AGT-77 the turn entry exposes exactly the three runtime names', async () => {
  const api = await import('@offscreen/agents/turn');
  assert.deepEqual(Object.keys(api).sort(), [
    'CONTEXT_CAPS',
    'assembleModelContext',
    'runTurn',
  ]);
});

test('AGT-78 the composition entry exposes exactly its runtime names', async () => {
  const api = await import('@offscreen/agents/composition');
  assert.deepEqual(Object.keys(api).sort(), [
    'FileExistsError',
    'FileNotFoundError',
    'IsDirectoryError',
    'LocalToolRefusal',
    'MASTRA_TOOL_VERSION',
    'WORKSPACE_TOOLS_CONFIG',
    'Workspace',
    'bindLocalTool',
    'composeAgent',
    'settleInvocation',
    'skillToolBindings',
    'workspaceToolBindings',
  ]);
});
