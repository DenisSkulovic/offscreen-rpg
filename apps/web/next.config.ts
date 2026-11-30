import type { NextConfig } from 'next';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { D08_API_PATHS, readD08WebBinding } from './src/server/d08-profile';
import {
  parseBuildProfile,
  resolveRuntimeBinding,
} from './src/server/web-profile';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../..');

/** Segment-bounded legacy families; exact root plus slash descendants. Keep equal to proxy.ts. */
const LEGACY_FAMILIES = [
  'me',
  'auth',
  'stories',
  'drafts',
  'storytellers',
  'admin',
  'chamber-tools',
  'terminal-auth',
  'health',
  'web/v1',
] as const;

export default function nextConfig(phase: string): NextConfig {
  const built = parseBuildProfile(phase, process.env);
  if (!built.ok) throw new Error(`Invalid web profile: ${built.code}`);
  const profile = built.profile;

  const config: NextConfig = {
    agentRules: false, // Repository instructions are maintained in the root AGENTS.md.
    // Slot browsers use 127.0.0.1 while `next dev` treats localhost as its own origin.
    allowedDevOrigins: ['127.0.0.1'],
    // Nonsecret enum marker only; never an origin or namespace.
    env: { OFFSCREEN_WEB_ARTIFACT_PROFILE: profile },
    output: 'standalone',
    outputFileTracingRoot: repoRoot,
    poweredByHeader: false,
  };

  // Release build has no runtime binding and zero external rewrites.
  if (profile === 'release-edge') return config;

  config.rewrites = async () => {
    const binding = resolveRuntimeBinding(profile, process.env);
    if (!binding.ok) throw new Error(`Invalid web profile: ${binding.code}`);
    const legacy = LEGACY_FAMILIES.flatMap((family) => [
      {
        source: `/api/${family}`,
        destination: `${binding.origin}/api/${family}`,
      },
      {
        source: `/api/${family}/:path*`,
        destination: `${binding.origin}/api/${family}/:path*`,
      },
    ]);
    // D08: three literal rows (no wildcard) only on a selected valid dev-slot binding; proxy enforces methods.
    const d08 = readD08WebBinding(profile, process.env);
    if (d08 === null) return legacy;
    return [
      ...legacy,
      ...D08_API_PATHS.map((path) => ({
        source: path,
        destination: `${d08.origin}${path}`,
      })),
    ];
  };
  return config;
}
