import assert from 'node:assert/strict';
import * as composition from '@offscreen/agents/composition';
import * as db from '@offscreen/agents/db';
import * as persistence from '@offscreen/agents/persistence';
import * as skills from '@offscreen/agents/skills';
import * as turn from '@offscreen/agents/turn';
import * as turnWording from '@offscreen/agents/turn-wording';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('AGT-77 the turn entry exposes exactly its runtime names', () => {
  assert.deepEqual(Object.keys(turn).sort(), [
    'CONTEXT_CAPS',
    'REFUSAL_CODES',
    'TURN_CODES',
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

test('AGT-77 the turn-wording entry exposes the digest of a turn’s sentences', () => {
  assert.deepEqual(Object.keys(turnWording), ['turnWordingDigest']);
});

test('AGT-176 AGT-177 AGT-192 the db entry exposes the four tables and the states of a call', () => {
  assert.deepEqual(Object.keys(db).sort(), [
    'TOOL_CALL_STATES',
    'agentToolCall',
    'agentTurn',
    'skillBlob',
    'skillVersion',
  ]);
});

test('AGT-165 AGT-166 the persistence entry exposes the two factories of the record', () => {
  assert.deepEqual(Object.keys(persistence).sort(), [
    'createToolCallRuns',
    'createTurnRecords',
  ]);
});

test('AGT-77 the skills entry exposes exactly its runtime names', () => {
  assert.deepEqual(Object.keys(skills).sort(), [
    'SKILL_NAME_PATTERN',
    'createSkillService',
  ]);
});

test('AGT-190 AGT-193 AGT-194 the skill service needs no database to be created, and offers its operations', () => {
  const service = skills.createSkillService();
  assert.deepEqual(
    Object.getOwnPropertyNames(Reflect.getPrototypeOf(service)).filter((name) =>
      ['prepare', 'persist', 'publish', 'openSkills', 'listNames'].includes(
        name,
      ),
    ).length,
    5,
  );
});
