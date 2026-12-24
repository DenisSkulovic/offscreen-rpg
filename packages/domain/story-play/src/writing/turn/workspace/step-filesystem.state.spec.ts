// Specification: what the filesystem of one tool call reports and does not serve (SP-57).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { StepFilesystem } from './step-filesystem.state.js';
import { FileNotFoundError } from '@offscreen/agents/composition';
import { WorkspaceRefusal } from './workspace.errors.js';
import type { WorkspaceService } from './workspace.service.js';

const unused = () => assert.fail('the workspace is not asked');

const workspace: Pick<WorkspaceService, keyof WorkspaceService> = {
  listLive: unused,
  find: unused,
  isDirectory: unused,
  readText: unused,
  prepare: unused,
  commit: unused,
};

const call = {
  storyId: 'story',
  stepId: 'step',
  attemptId: 'attempt',
  effectKey: 'turn:e1',
  tool: 'base',
  inputDigest: '0'.repeat(64),
};

it('SP-57: an operation the workspace does not serve is refused as unsupported', async () => {
  const filesystem = new StepFilesystem(workspace, call, unused);
  for (const operation of [
    filesystem.appendFile(),
    filesystem.copyFile(),
    filesystem.mkdir(),
    filesystem.rmdir(),
  ]) {
    await assert.rejects(
      operation,
      (error) =>
        error instanceof WorkspaceRefusal && error.code === 'unsupported',
    );
  }
});

it('SP-57: deleting a file that is not there changes nothing and is reported as without effect', async () => {
  const effects: unknown[] = [];
  const filesystem = new StepFilesystem(
    { ...workspace, find: () => Promise.resolve(undefined) },
    call,
    (effect) => {
      effects.push(effect);
    },
  );
  await assert.rejects(filesystem.deleteFile('none.md'), FileNotFoundError);
  assert.deepEqual(effects, [{ kind: 'known-no-effect' }]);
});
