import type { NextConfig } from 'next';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseBuildProfile,
  resolveRuntimeBinding,
} from './src/server/web-profile';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../..');

/** Segment-bounded API families; exact root plus slash descendants. Keep equal to proxy.ts. */
const LOCAL_API_FAMILIES = ['me', 'auth', 'health'] as const;

/** Everything except the API prefix (segment-bounded: `/api` and `/api/...`, not `/apiary`). */
const NON_API_PATHS = '/((?!api(?:/|$)).*)';

const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
];

export default function nextConfig(phase: string): NextConfig {
  const built = parseBuildProfile(phase, process.env);
  if (!built.ok) throw new Error(`Invalid web profile: ${built.code}`);
  const profile = built.profile;

  const config: NextConfig = {
    agentRules: false,
    allowedDevOrigins: ['127.0.0.1'],
    env: { OFFSCREEN_WEB_ARTIFACT_PROFILE: profile },
    output: 'standalone',
    outputFileTracingRoot: repoRoot,
    poweredByHeader: false,
    headers: async () => [{ source: NON_API_PATHS, headers: SECURITY_HEADERS }],
  };

  if (profile === 'release-edge') return config;

  config.rewrites = async () => {
    const binding = resolveRuntimeBinding(profile, process.env);
    if (!binding.ok) throw new Error(`Invalid web profile: ${binding.code}`);
    return LOCAL_API_FAMILIES.flatMap((family) => [
      {
        source: `/api/${family}`,
        destination: `${binding.origin}/api/${family}`,
      },
      {
        source: `/api/${family}/:path*`,
        destination: `${binding.origin}/api/${family}/:path*`,
      },
    ]);
  };
  return config;
}
