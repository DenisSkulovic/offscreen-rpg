// Specification: what the model is told about its tools (SP-229), read from the bytes of the
// provider request that Models' real step invoker prepares. Nothing is sent and no tool runs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FileTool } from './file.tool.js';
import { bindTools, sentTools } from '../../../../test/fixtures/model-tools.js';

describe('the tool definitions the model receives', () => {
  it('SP-54 opens exactly the captured profile’s skills, and none for a profile without', async () => {
    assert.deepEqual((await bindTools([], FileTool)).opened, []);
    assert.deepEqual(
      (await bindTools(['skill-1', 'skill-2'], FileTool)).opened,
      [['skill-1', 'skill-2']],
    );
  });
});

describe('the tool definitions the model receives', () => {
  it('SP-54 offers the skill tools only to a profile with skills', async () => {
    const plain = await sentTools();
    const skilled = await sentTools({ withSkills: true });
    const added = [...skilled.keys()].filter((name) => !plain.has(name));
    assert.ok(added.includes('skill') && added.includes('skill_read'));
    assert.ok(added.every((name) => name.startsWith('skill')));
  });
});
