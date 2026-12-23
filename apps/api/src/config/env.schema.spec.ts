import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STORY_ENV } from '../../test/fixtures/host-story-env.js';
import { apiEnvSchema, storyEnvSchema } from './env.schema.js';

/** The settings a refusal names, and everything it says. */
function refusal(result: ReturnType<typeof storyEnvSchema.safeParse>) {
  return {
    names: result.error?.issues.map((issue) => issue.path.join('.')),
    text: JSON.stringify(result.error?.issues),
  };
}

test('API-5 the process settings have defaults, and numbers are read from digits only', () => {
  assert.deepEqual(apiEnvSchema.parse({}), {
    API_HOST: '127.0.0.1',
    API_PORT: 3001,
    API_TRUSTED_PROXY_HOPS: 0,
  });
  assert.equal(apiEnvSchema.parse({ API_PORT: '65535' }).API_PORT, 65535);
  for (const port of ['0x10', '1e3', ' 80', '65536']) {
    assert.equal(apiEnvSchema.safeParse({ API_PORT: port }).success, false);
  }
});

test('API-6 a story setting that cannot be read is named without its value', () => {
  for (const name of ['PAYLOAD_CODEC_KEYS', 'WRITER_ROUTES']) {
    const { names, text } = refusal(
      storyEnvSchema.safeParse({
        ...STORY_ENV,
        OFFSCREEN_DEPLOYMENT: 'development-poc',
        [name]: '{"secret-canary',
      }),
    );
    assert.deepEqual(names, [name]);
    assert.ok(!text.includes('secret-canary'));
  }
});
