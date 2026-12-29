// Story settings that the configuration reader accepts, for specs of what reads or uses them.
/** The least a route the writer-routes schema accepts. */
export const scriptedRoute = {
  supplier: 'scripted',
  providerId: 'e2e-provider',
  modelId: 'e2e/scripted',
  endpoint: 'https://models.e2e.invalid/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1000000',
    outputMicrousdPerMillionTokens: '1000000',
  },
  maxOutputTokensPerStep: 65536,
  capMicrousd: {
    setup: '1000000',
    opening: '1000000',
    continuation: '1000000',
  },
};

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
