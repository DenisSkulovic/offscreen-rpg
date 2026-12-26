import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ListedStarterRelease } from './starter-release.state.js';

const template = (key: string) => ({
  key,
  version: 3,
  digest: `digest-${key}`,
  title: `Title ${key}`,
  summary: `Summary ${key}`,
  text: `Text ${key}`,
});
const release = () =>
  new ListedStarterRelease([template('one'), template('two')]);

test('CPK-3 CPK-25 the listing is each template key, version, digest, title and summary, without its text', () => {
  assert.deepEqual(release().listTemplates(), [
    {
      key: 'one',
      version: 3,
      digest: 'digest-one',
      title: 'Title one',
      summary: 'Summary one',
    },
    {
      key: 'two',
      version: 3,
      digest: 'digest-two',
      title: 'Title two',
      summary: 'Summary two',
    },
  ]);
});

test('CPK-4 CPK-25 a key answers its own template, an unknown key nothing, and no pin is resolved', () => {
  assert.deepEqual(release().getTemplate('two'), template('two'));
  assert.equal(release().getTemplate('missing'), undefined);
  assert.equal('resolveTemplate' in release(), false);
});

test('CPK-15 returned values are frozen and later reads are unchanged', () => {
  const read = release();
  const before = JSON.stringify(read.listTemplates());
  assert.equal(Object.isFrozen(read), true);
  const attempts = [
    () => Object.assign(read.listTemplates()[0] ?? {}, { title: 'x' }),
    () => Array.prototype.push.call(read.listTemplates(), {}),
    () => Object.assign(read.getTemplate('one') ?? {}, { text: 'x' }),
    () => Object.assign(read.getTemplate('two') ?? {}, { text: 'x' }),
  ];
  for (const attempt of attempts) {
    assert.throws(attempt, TypeError);
  }
  assert.equal(JSON.stringify(read.listTemplates()), before);
  assert.equal(read.getTemplate('one')?.text, 'Text one');
});
