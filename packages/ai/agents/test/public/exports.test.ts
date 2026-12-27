import assert from 'node:assert/strict';
import * as composition from '@offscreen/agents/composition';
import * as turn from '@offscreen/agents/turn';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('AGT-77 the turn entry exposes exactly the three runtime names', () => {
  assert.deepEqual(Object.keys(turn).sort(), [
    'CONTEXT_CAPS',
    'assembleModelContext',
    'createTurnService',
  ]);
});

test('AGT-77 the composition entry exposes exactly its runtime names', () => {
  assert.deepEqual(Object.keys(composition).sort(), [
    'FileExistsError',
    'FileNotFoundError',
    'IsDirectoryError',
    'LocalToolRefusal',
    'MASTRA_TOOL_VERSION',
    'WORKSPACE_TOOLS_CONFIG',
    'Workspace',
    'bindLocalTool',
    'composeAgent',
    'createToolServices',
    'cutPage',
    'maxPageBytes',
    'offsetArgument',
    'pagingNote',
    'withStatedBound',
  ]);
});
