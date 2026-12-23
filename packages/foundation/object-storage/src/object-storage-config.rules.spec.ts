import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readObjectStorageConfig } from './object-storage-config.rules.js';

const valid = {
  OBJECT_STORAGE_BUCKET: 'offscreen-dev',
  OBJECT_STORAGE_REGION: 'us-east-1',
};

test('OBJ-1 the setting is read from the five OBJECT_STORAGE variables', () => {
  assert.deepEqual(readObjectStorageConfig(valid), {
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    forcePathStyle: false,
  });
  assert.deepEqual(
    readObjectStorageConfig({
      ...valid,
      OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:8333',
      OBJECT_STORAGE_PREFIX: 'run-1',
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
      UNRELATED: 'ignored',
    }),
    {
      bucket: 'offscreen-dev',
      region: 'us-east-1',
      endpoint: 'http://127.0.0.1:8333',
      prefix: 'run-1',
      forcePathStyle: true,
    },
  );
  assert.equal(
    readObjectStorageConfig({
      ...valid,
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'false',
    }).forcePathStyle,
    false,
  );
});

test('OBJ-1 an https endpoint is accepted as given', () => {
  assert.equal(
    readObjectStorageConfig({
      ...valid,
      OBJECT_STORAGE_ENDPOINT: 'https://store.example',
    }).endpoint,
    'https://store.example',
  );
});

test('OBJ-2 an unset or malformed setting throws an error naming the setting, not its value', () => {
  const cases: [string, string | undefined][] = [
    ['OBJECT_STORAGE_BUCKET', undefined],
    ['OBJECT_STORAGE_BUCKET', ''],
    ['OBJECT_STORAGE_REGION', undefined],
    ['OBJECT_STORAGE_REGION', ''],
    ['OBJECT_STORAGE_ENDPOINT', ''],
    ['OBJECT_STORAGE_ENDPOINT', 'ftp://secret-host.example'],
    ['OBJECT_STORAGE_ENDPOINT', 'not a url secret-host'],
    ['OBJECT_STORAGE_FORCE_PATH_STYLE', 'yes-secret'],
    ['OBJECT_STORAGE_FORCE_PATH_STYLE', 'TRUE'],
    ['OBJECT_STORAGE_FORCE_PATH_STYLE', ''],
  ];
  for (const [name, value] of cases) {
    const env = { ...valid, [name]: value };
    assert.throws(
      () => readObjectStorageConfig(env),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes(name) &&
        (!value || !error.message.includes(value)),
      `${name}=${String(value)}`,
    );
  }
});
