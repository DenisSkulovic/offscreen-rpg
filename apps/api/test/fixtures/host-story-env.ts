// Story settings that the configuration reader accepts, for specs of what reads or uses them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const parsed: unknown = JSON.parse(
  readFileSync('../../infra/development/scripted-route.json', 'utf8'),
);
assert.ok(typeof parsed === 'object' && parsed !== null);
export const scriptedRoute: object = parsed;

export const STORY_ENV = {
  STARTER_CONTENT_DIR: '/srv/starter',
  TEMPORAL_ADDRESS: '127.0.0.1:7233',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'story',
  PAYLOAD_CODEC_KEYS: JSON.stringify({
    current: { id: 'k', key: Buffer.alloc(32, 1).toString('base64url') },
    previous: [],
  }),
  WRITER_ROUTES: JSON.stringify({ scripted: scriptedRoute }),
  REDIS_URL: 'redis://cache:secret-canary@127.0.0.1:6379',
  OBJECT_STORAGE_BUCKET: 'bucket',
  OBJECT_STORAGE_REGION: 'us-east-1',
  OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:9',
  OBJECT_STORAGE_ACCESS_KEY_ID: 'a',
  OBJECT_STORAGE_SECRET_ACCESS_KEY: 'b',
};
