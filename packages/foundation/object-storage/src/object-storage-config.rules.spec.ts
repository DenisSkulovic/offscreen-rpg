import { expect, test } from 'vitest';

import { readObjectStorageConfig } from './object-storage-config.rules.js';

const VALID = {
  OBJECT_STORAGE_BUCKET: 'offscreen-dev',
  OBJECT_STORAGE_REGION: 'us-east-1',
};

test('OBJ-1 the bucket and region alone leave path-style addressing off', () => {
  const config = readObjectStorageConfig(VALID);

  expect(config).toStrictEqual({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    forcePathStyle: false,
  });
});

test('OBJ-1 the setting is read from the five OBJECT_STORAGE variables', () => {
  const env = {
    ...VALID,
    OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:8333',
    OBJECT_STORAGE_PREFIX: 'run-1',
    OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
    UNRELATED: 'ignored',
  };

  const config = readObjectStorageConfig(env);

  expect(config).toStrictEqual({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:8333',
    prefix: 'run-1',
    forcePathStyle: true,
  });
});

test('OBJ-1 path-style addressing is off when the setting is false', () => {
  const env = { ...VALID, OBJECT_STORAGE_FORCE_PATH_STYLE: 'false' };

  const config = readObjectStorageConfig(env);

  expect(config.forcePathStyle).toBe(false);
});

test('OBJ-1 an https endpoint is accepted as given', () => {
  const env = {
    ...VALID,
    OBJECT_STORAGE_ENDPOINT: 'https://store.example',
  };

  const config = readObjectStorageConfig(env);

  expect(config.endpoint).toBe('https://store.example');
});

test.each([
  { name: 'OBJECT_STORAGE_BUCKET', value: undefined },
  { name: 'OBJECT_STORAGE_BUCKET', value: '' },
  { name: 'OBJECT_STORAGE_REGION', value: undefined },
  { name: 'OBJECT_STORAGE_REGION', value: '' },
  { name: 'OBJECT_STORAGE_ENDPOINT', value: '' },
  { name: 'OBJECT_STORAGE_ENDPOINT', value: 'ftp://secret-host.example' },
  { name: 'OBJECT_STORAGE_ENDPOINT', value: 'not a url secret-host' },
  { name: 'OBJECT_STORAGE_FORCE_PATH_STYLE', value: 'yes-secret' },
  { name: 'OBJECT_STORAGE_FORCE_PATH_STYLE', value: 'TRUE' },
  { name: 'OBJECT_STORAGE_FORCE_PATH_STYLE', value: '' },
])(
  'OBJ-2 $name set to "$value" throws an error naming the setting, not its value',
  ({ name, value }) => {
    const env = { ...VALID, [name]: value };

    expect(() => readObjectStorageConfig(env)).toThrow(
      expect.objectContaining({
        name: 'Error',
        message: `Object storage setting ${name} is missing or invalid`,
      }),
    );
  },
);
