// Specification: the file tools of one step over its workspace, the effect each call reports, and the
// skill tools of the captured profile (SP-54, SP-57, SP-72, SP-73, SP-230). The workspace is a stub;
// the tools are Agents' own.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { ToolScope } from '../../../tools/story-tool.types.js';
import { StoryErased } from '../../../story/story-play.errors.js';
import { FileTool } from './file.tool.js';
import { WorkspaceRefusal } from './workspace.errors.js';
import { normalize } from './workspace.rules.js';
import type { WorkspaceService } from './workspace.service.js';
import type { Change, CurrentFile, WriteCall } from './workspace.types.js';
import { toolScope } from '../../../../test/fixtures/bound-tool.js';
import { bindTools, sentTools } from '../../../../test/fixtures/model-tools.js';

describe('the tool definitions the model receives', () => {
  it('SP-54 opens exactly the captured profile’s skills, and none for a profile without', async () => {
    assert.deepEqual((await bindTools([], FileTool)).opened, []);
    assert.deepEqual(
      (await bindTools(['skill-1', 'skill-2'], FileTool)).opened,
      [['skill-1', 'skill-2']],
    );
  });

  it('SP-54 offers the skill tools only to a profile with skills', async () => {
    const plain = await sentTools();
    const skilled = await sentTools({ withSkills: true });
    const added = [...skilled.keys()].filter((name) => !plain.has(name));
    assert.ok(added.includes('skill') && added.includes('skill_read'));
    assert.ok(added.every((name) => name.startsWith('skill')));
  });
});

const texts = createTextStore();

/** The file tools over a workspace holding `notes/a.md`; `refusal` is what a commit throws, `tooLarge` what
 * preparing a change does. */
async function toolsOver(
  refusal?: Error,
  tooLarge?: Error,
  filesRead: ToolScope['filesRead'] = new Map(),
) {
  const committed: [WriteCall, readonly Change[]][] = [];
  const file: CurrentFile = {
    path: 'notes/a.md',
    revision: 1,
    textId: 'text',
    byteLength: 3,
    createdAt: new Date(0),
  };
  const found = (path: string) =>
    normalize(path) === file.path ? file : undefined;
  const workspace: Pick<WorkspaceService, keyof WorkspaceService> = {
    listLive: () => Promise.resolve([file]),
    find: (_stepId, path) => Promise.resolve(found(path)),
    isDirectory: (_stepId, path) =>
      Promise.resolve(['', 'notes'].includes(normalize(path))),
    readText: () => Promise.resolve('old'),
    prepare: async ({ path }, content) => {
      if (tooLarge !== undefined) {
        throw tooLarge;
      }
      const text = await texts.prepareText(content);
      return {
        path: normalize(path),
        text,
      };
    },
    commit: (call, changes) => {
      if (refusal !== undefined) {
        return Promise.reject(refusal);
      }
      committed.push([call, changes]);
      return Promise.resolve();
    },
  };
  const bindings = await new FileTool(
    workspace,
    { openSkills: () => Promise.reject(new Error('there are no skills')) },
    scriptedDatabase().db,
  ).bind({ ...toolScope, filesRead });
  const run = async (name: string, input: object) => {
    const binding = bindings.find((b) => b.name === name);
    assert.ok(binding, name);
    return await binding.invoke(input, {
      effectKey: 'turn:e1',
      signal: new AbortController().signal,
    });
  };
  const changed = () =>
    committed.flatMap(([, changes]) =>
      changes.map(({ path, text }) => [path, text !== undefined]),
    );
  return { run, committed, changed };
}

it('SP-72 SP-57 a write commits under its own call, and is then known to have applied', async () => {
  const { run, committed, changed } = await toolsOver();
  const result = await run('write_file', { path: '/b.md', content: 'x' });
  assert.equal(result.outcome.kind, 'ok');
  assert.deepEqual(result.disposition, {
    kind: 'known-applied',
    receiptRef: 'turn:e1',
  });
  assert.deepEqual(committed[0]?.[0], {
    storyId: 'story',
    stepId: 'step',
    attemptId: 'attempt',
    effectKey: 'turn:e1',
    tool: 'write_file',
    inputDigest: result.custody?.intentSha256,
  });
  assert.deepEqual(changed(), [['b.md', true]]);
});

it('SP-57 SP-73 SP-204 a commit the workspace refuses is known to have had no effect', async () => {
  for (const [refusal, kind] of [
    [new WorkspaceRefusal('workspace-closed'), 'failed'],
    [new WorkspaceRefusal('too-many-files'), 'recoverable'],
    [new StoryErased('story'), 'failed'],
  ] as const) {
    const { run } = await toolsOver(refusal);
    const result = await run('write_file', { path: 'b.md', content: 'x' });
    assert.equal(result.outcome.kind, kind, refusal.name);
    assert.equal(result.disposition.kind, 'known-no-effect', refusal.name);
  }
});

it('SP-57 a write refused before its commit is known to have had no effect, and says why', async () => {
  const existing = { path: 'notes/a.md', content: 'x', overwrite: false };
  const tooLarge = new WorkspaceRefusal('file-too-large');
  for (const [name, input, code, thrown] of [
    ['move_file', { source: 'none.md', destination: 'c.md' }, 'file-not-found'],
    [
      'move_file',
      { source: 'notes/a.md', destination: 'notes/a.md' },
      'file-exists',
    ],
    ['write_file', existing, 'file-exists'],
    ['write_file', { path: 'b.md', content: 'x' }, 'file-too-large', tooLarge],
  ] as const) {
    const { run, committed } = await toolsOver(undefined, thrown);
    await run('read_file', { path: 'notes/a.md' });
    const { outcome, disposition } = await run(name, input);
    assert.ok(outcome.kind === 'recoverable', `${name} ${outcome.kind}`);
    assert.equal(outcome.code, code);
    assert.equal(disposition.kind, 'known-no-effect');
    assert.deepEqual(committed, []);
  }
});

const writes = [
  ['write_file', { path: 'b.md', content: 'x' }],
  ['edit_file', { path: 'notes/a.md', old_string: 'old', new_string: 'new' }],
  ['move_file', { source: 'notes/a.md', destination: 'c.md' }],
] as const;

it('SP-57 a write that fails while it is planned, before its commit, is known to have had no effect', async () => {
  for (const [name, input] of writes) {
    const { run, committed } = await toolsOver(
      undefined,
      new Error('the database is gone'),
    );
    await run('read_file', { path: 'notes/a.md' });
    const { outcome, disposition } = await run(name, input);
    assert.deepEqual(
      outcome,
      { kind: 'failed', code: 'operation-error', effect: 'none' },
      name,
    );
    assert.equal(disposition.kind, 'known-no-effect', name);
    assert.deepEqual(committed, [], name);
  }
});

it('SP-57 a commit whose outcome is lost is left unknown', async () => {
  for (const [name, input] of writes) {
    const { run } = await toolsOver(new Error('connection lost'));
    await run('read_file', { path: 'notes/a.md' });
    const result = await run(name, input);
    assert.equal(result.outcome.kind, 'unknown', name);
    assert.equal(result.disposition.kind, 'none-observed', name);
  }
});

it('SP-54 a file that exists is written only after it was read in this turn', async () => {
  const { run, changed } = await toolsOver();
  const write = { path: 'notes/a.md', content: 'new' };
  const unread = await run('write_file', write);
  assert.equal(unread.outcome.kind, 'recoverable');
  assert.deepEqual(changed(), []);
  await run('read_file', { path: 'notes/a.md' });
  assert.equal((await run('write_file', write)).outcome.kind, 'ok');
  assert.deepEqual(changed(), [['notes/a.md', true]]);
});

it('SP-54 a file read by an earlier call is written without reading it again, over other tools', async () => {
  const filesRead: ToolScope['filesRead'] = new Map();
  const first = await toolsOver(undefined, undefined, filesRead);
  await first.run('read_file', { path: 'notes/a.md' });
  // What a later call is given: the list as plain data, in new tools.
  const listed = [...filesRead];
  assert.deepEqual(JSON.parse(JSON.stringify(listed)), listed);
  const given = new Map(structuredClone(listed));
  const later = await toolsOver(undefined, undefined, given);
  const write = { path: 'notes/a.md', content: 'new' };
  assert.equal((await later.run('write_file', write)).outcome.kind, 'ok');
});

it('SP-72 a move writes the new path and deletes the old in one commit, and a delete only deletes', async () => {
  const moved = await toolsOver();
  await moved.run('move_file', {
    source: '/notes/a.md',
    destination: 'c.md',
  });
  assert.equal(moved.committed.length, 1);
  assert.deepEqual(moved.changed(), [
    ['c.md', true],
    ['notes/a.md', false],
  ]);
  const deleted = await toolsOver();
  await deleted.run('delete', { path: '/notes/a.md' });
  assert.deepEqual(deleted.changed(), [['notes/a.md', false]]);
});

it('SP-57 a missing file, a directory read as a file and a missing folder are each refused', async () => {
  const { run } = await toolsOver();
  for (const [name, path, code] of [
    ['read_file', 'none.md', 'file-not-found'],
    ['read_file', 'notes', 'is-directory'],
    ['list_files', 'none', 'file-not-found'],
    ['delete', 'none.md', 'file-not-found'],
  ] as const) {
    const { outcome } = await run(name, { path });
    assert.ok(outcome.kind === 'recoverable', `${name} ${path}`);
    assert.equal(outcome.code, code, `${name} ${path}`);
  }
});

it('SP-230 every file tool takes the longest paths a submission may name', async () => {
  const longest = '\u0001'.repeat(512);
  for (const [name, input] of [
    ['read_file', { path: longest }],
    ['list_files', { path: longest }],
    ['grep', { pattern: 'a', path: longest }],
    ['delete', { path: longest }],
    ['move_file', { source: longest, destination: `${longest.slice(1)}b` }],
  ] as const) {
    const { outcome } = await (await toolsOver()).run(name, input);
    assert.notEqual(Reflect.get(outcome, 'code'), 'input-too-large', name);
  }
});
