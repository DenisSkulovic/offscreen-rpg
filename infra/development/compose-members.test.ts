import assert from 'node:assert/strict';
import { test } from 'vitest';
import { members } from './compose-members.ts';
import type { Docker } from './compose-members.ts';

const QUERY = {
  root: '/checkout',
  project: 'p',
  names: ['phoenix', 'haproxy'],
};

const container = (service: string, directory = '/checkout') =>
  JSON.stringify({
    labels: {
      'com.docker.compose.service': service,
      'com.docker.compose.project.working_dir': directory,
    },
    status: 'running',
    health: 'healthy',
  });

/** Docker with these containers in the project. */
const dockerWith =
  (...containers: string[]): Docker =>
  ([command]) =>
    command === 'ps'
      ? containers.map((_, index) => `${String(index)}\n`).join('')
      : `${containers.join('\n')}\n`;

test('OBG-19 OBP-7 each named member is stated once, also one without a container', () => {
  assert.deepEqual(
    members(QUERY, dockerWith(container('phoenix'), container('other'))),
    ['phoenix running healthy', 'haproxy absent none'],
  );
});

test('OBG-19 OBP-7 a project without containers has only absent members', () => {
  assert.deepEqual(members(QUERY, dockerWith()), [
    'phoenix absent none',
    'haproxy absent none',
  ]);
});

test('OBG-19 OBP-7 a member created from another directory is refused', () => {
  assert.throws(
    () => members(QUERY, dockerWith(container('haproxy', '/elsewhere'))),
    /the haproxy container of project p was created from another directory/,
  );
});

test('OBG-19 OBP-7 two containers of one member are refused', () => {
  const twice = dockerWith(container('phoenix'), container('phoenix'));
  assert.throws(() => members(QUERY, twice), /more than one phoenix container/);
});
