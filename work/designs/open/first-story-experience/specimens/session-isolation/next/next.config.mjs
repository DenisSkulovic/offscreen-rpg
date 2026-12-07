/* eslint-disable -- disposable investigation specimen, not product source */
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../../../../../../..');
export default {
  agentRules: false,
  transpilePackages: ['@offscreen/authn-web'],
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  typescript: { ignoreBuildErrors: true },
  rewrites: async () => [
    { source: '/api/:path*', destination: 'http://127.0.0.1:3911/api/:path*' },
  ],
};
