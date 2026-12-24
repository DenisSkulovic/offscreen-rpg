// Specification: what the filesystem of one tool call answers, reports and does not serve (SP-54,
// SP-57).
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

/** A workspace that holds `notes/plan.md`, whose commits fail the case. */
const holdingPlan = {
  ...workspace,
  find: (_step: string, path: string) =>
    Promise.resolve(path === PLAN.path ? PLAN : undefined),
  isDirectory: (_step: string, path: string) =>
    Promise.resolve(path === '/notes'),
};
const PLAN = {
  path: 'notes/plan.md',
  revision: 2,
  textId: 'text',
  byteLength: 12,
  createdAt: new Date('2026-06-01T12:00:00.000Z'),
};

it('SP-54: a file has its size and the time of its revision, a folder is told from a file, and a missing path is neither', async () => {
  const filesystem = new StepFilesystem(holdingPlan, call, unused);
  assert.deepEqual(await filesystem.stat(PLAN.path), {
    name: 'plan.md',
    path: PLAN.path,
    type: 'file',
    size: 12,
    createdAt: PLAN.createdAt,
    modifiedAt: PLAN.createdAt,
  });
  const folder = await filesystem.stat('/notes');
  assert.deepEqual(
    [folder.type, folder.name, folder.path],
    ['directory', 'notes', 'notes'],
  );
  await assert.rejects(filesystem.stat('none.md'), FileNotFoundError);
});

it('SP-57: deleting a file that is not there changes nothing and is reported as without effect', async () => {
  const effects: unknown[] = [];
  const filesystem = new StepFilesystem(holdingPlan, call, (effect) => {
    effects.push(effect);
  });
  await assert.rejects(filesystem.deleteFile('none.md'), FileNotFoundError);
  assert.deepEqual(effects, [{ kind: 'known-no-effect' }]);
});
