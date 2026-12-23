import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '@offscreen/db';
import { stub } from '../../test/fixtures/stub.js';
import { DevStoriesModule } from '../modules/dev-stories/dev-stories.module.js';
import type { DevInspection } from '../modules/story-play/story-play.providers.js';
import { createLocalInspection } from './local-inspection.module.js';

class Auth {
  readonly registration = 'auth';
}
const auth = { module: Auth };
const database = stub<Database>({});

test('API-3 inspection routes are registered only for a story runtime that has a development inspection', () => {
  const register = createLocalInspection();
  for (const story of [undefined, {}]) {
    assert.equal(register({ auth, database, story }), undefined);
  }
  const dev: DevInspection = {
    inspection: stub<DevInspection['inspection']>({}),
    inspectors: ['user-1'],
  };
  const registered = register({ auth, database, story: { dev } });
  assert.deepEqual(registered, DevStoriesModule.register({ auth, dev }));
  assert.equal(registered.module, DevStoriesModule);
});
