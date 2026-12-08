// `pnpm dev:codec <port>`: lets this checkout's Temporal UI show decoded payloads while the
// process runs. scripts/dev-actions.sh supplies the story settings from the checkout's role
// files. The server and its checks are @offscreen/temporal-payloads/codec-server.
/* global process, console, Buffer, URL */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const load = (path) => import(pathToFileURL(join(root, path)).href);
const { createDataConverter, KeyRing } = await load(
  'packages/foundation/temporal-payloads/dist/index.js',
);
const { createCodecServer } = await load(
  'packages/foundation/temporal-payloads/dist/codec-server.js',
);
const { S3ObjectStorage } = await load(
  'packages/foundation/object-storage/dist/index.js',
);
const { S3Client } = createRequire(join(root, 'apps/worker/package.json'))(
  '@aws-sdk/client-s3',
);

const env = process.env;
const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('usage: dev.sh codec <port>, 1024-65535');

const keys = JSON.parse(env.PAYLOAD_CODEC_KEYS);
const key = (entry) => ({
  id: entry.id,
  key: Buffer.from(entry.key, 'base64url'),
});
const { payloadCodecs } = createDataConverter({
  keyRing: new KeyRing({
    current: key(keys.current),
    previous: keys.previous.map(key),
  }),
  claimCheck: {
    storage: new S3ObjectStorage({
      client: new S3Client({
        region: env.OBJECT_STORAGE_REGION,
        endpoint: env.OBJECT_STORAGE_ENDPOINT,
        forcePathStyle: env.OBJECT_STORAGE_FORCE_PATH_STYLE === 'true',
      }),
      bucket: env.OBJECT_STORAGE_BUCKET,
    }),
    namespace: env.TEMPORAL_NAMESPACE,
  },
});

const uiOrigin = `http://127.0.0.1:${env.TEMPORAL_UI_PORT}`;
const { server, loginPath } = createCodecServer({
  codecs: payloadCodecs,
  namespace: env.TEMPORAL_NAMESPACE,
  uiOrigin,
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Payload decoding for namespace ${env.TEMPORAL_NAMESPACE}.

1. Open this once in the browser you use for the Temporal UI (do not share it):
   http://127.0.0.1:${port}${loginPath}
2. Open the Temporal UI at ${uiOrigin} (127.0.0.1, not localhost).
3. In its codec server settings (top bar), use the browser's own setting with
   endpoint http://127.0.0.1:${port} and "include cross-origin credentials" on.

Ctrl-C stops it; the login link and cookie stop working with it.`);
});
