// Specification: what the filesystem of one tool call does not serve (SP-57).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { StepFilesystem } from './step-filesystem.state.js';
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

it('SP-57: an operation the workspace does not serve is refused as unsupported', async () => {
  const filesystem = new StepFilesystem(
    workspace,
    {
      storyId: 'story',
      stepId: 'step',
      attemptId: 'attempt',
      effectKey: 'turn:e1',
      tool: 'base',
      inputDigest: '0'.repeat(64),
    },
    unused,
  );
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
