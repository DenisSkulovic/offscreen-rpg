import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ConfigurationError } from '../config/env.errors.js';
import { acceptRoute, requireSetting } from './story-play-settings.rules.js';

const refused = (name: string) => (error: unknown) => {
  assert.ok(error instanceof ConfigurationError);
  assert.equal(error.message, `Invalid Worker configuration: ${name}`);
  return true;
};

test('WRK-51: a setting that a route needs is given, or refused by its name', () => {
  assert.equal(requireSetting('key', 'MODELS_API_KEY'), 'key');
  assert.throws(() => {
    requireSetting(undefined, 'MODELS_API_KEY');
  }, refused('MODELS_API_KEY'));
});

test('WRK-2 MOD-181: a route that Models does not accept is refused with the setting, the route and the reason', () => {
  const made = {};
  const accepted = acceptRoute('live', function make() {
    return made;
  });
  assert.equal(accepted, made);
  assert.throws(
    () =>
      acceptRoute('live', () => {
        throw new TypeError('the reason');
      }),
    refused('WRITER_ROUTES (the live route: the reason)'),
  );
});
