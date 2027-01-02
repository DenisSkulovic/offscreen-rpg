import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDevApiOrigin } from './src/config/api-internal-url';
import { REQUEST_BODY_LIMIT_BYTES } from './src/config/request-body-limit';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../..');

/** Everything except the API prefix (segment-bounded: `/api` and `/api/...`, not `/apiary`). */
const NON_API_PATHS = '/((?!api(?:/|$)).*)';

const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  // No flow of Web uses a popup or serves a file to another origin.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  // Covers every response, assets and probes included; pages also get proxy.ts's nonce policy, and
  // a browser enforces both.
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=()',
  },
];

export default function nextConfig(phase: string): NextConfig {
  const config: NextConfig = {
    agentRules: false,
    allowedDevOrigins: ['127.0.0.1'],
    output: 'standalone',
    // The production build checks the application only; the browser tests and their
    // workstation helpers are checked by `typecheck` and are not in the image's context.
    typescript: { tsconfigPath: 'tsconfig.build.json' },
    outputFileTracingRoot: repoRoot,
    poweredByHeader: false,
    // No page uses `next/image`, so the optimizer is not served (WEB-64).
    images: { unoptimized: true },
    // Only to measure the end-to-end tests' coverage: a released build publishes no source.
    productionBrowserSourceMaps: process.env.E2E_COVERAGE === '1',
    transpilePackages: [
      '@offscreen/admin-web',
      '@offscreen/authn-web',
      '@offscreen/billing-web',
      '@offscreen/design-system',
      '@offscreen/document-viewer',
      '@offscreen/library-web',
      '@offscreen/stories-web',
      '@offscreen/story-play-web',
      '@offscreen/story-workbench-web',
      '@offscreen/web-http',
    ],
    headers: () =>
      Promise.resolve([{ source: NON_API_PATHS, headers: SECURITY_HEADERS }]),
  };

  // Next keeps a body in memory before a route runs, 10 MB by default (WEB-90). Development
  // forwards `/api` through here, so there the API's own limits hold.
  if (phase !== PHASE_DEVELOPMENT_SERVER) {
    config.experimental = {
      proxyClientMaxBodySize: REQUEST_BODY_LIMIT_BYTES,
    };
  }

  // Host development forwards the single /api prefix to the API. Every other phase
  // (build, standalone server) has no rewrites; the gateway owns /api in deployments.
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    const apiOrigin = resolveDevApiOrigin(process.env.API_INTERNAL_URL);
    if (!apiOrigin) {
      throw new Error(
        'API_INTERNAL_URL must be https://127.0.0.1:<port> for next dev',
      );
    }
    config.rewrites = () =>
      Promise.resolve({
        afterFiles: [
          { source: '/api/:path*', destination: `${apiOrigin}/api/:path*` },
        ],
      });

    // The developer panels exist only here. A build ignores the variable, so it has no
    // `page.dev.tsx` route and `@story-host` stays the tsconfig default (ordinary.tsx).
    if (process.env.OFFSCREEN_DEV_WORKBENCH === '1') {
      config.pageExtensions = ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'];
      config.turbopack = {
        resolveAlias: { '@story-host': './src/story-host/dev.tsx' },
      };
    }
  }
  return config;
}
