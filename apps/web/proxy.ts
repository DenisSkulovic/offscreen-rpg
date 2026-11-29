import { NextResponse, type NextRequest } from 'next/server';
import { PATHNAME_HEADER } from '@/src/features/session/safe-entry-destination';
import { resolveRuntimeBinding } from '@/src/server/web-profile';

/** Segment-bounded API families admitted for local/dev forwarding (deployment contract). */
const API_FAMILIES: ReadonlySet<string> = new Set([
  'me',
  'auth',
  'stories',
  'drafts',
  'storytellers',
  'admin',
  'chamber-tools',
  'terminal-auth',
  'health',
]);

/** Decoded segment must be one unambiguous safe segment. */
function safeSegment(segment: string): boolean {
  if (segment === '') return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return false;
  }
  if (decoded === '' || decoded === '.' || decoded === '..') return false;
  // Rejects control chars, encoded delimiters (%, /, \), and double encoding.
  return !/[\u0000-\u001f\u007f%/\\]/.test(decoded);
}

/** Admit only exact family roots and slash descendants; static family segments must be unencoded. */
function admittedApiPath(rawPath: string): boolean {
  if (!rawPath.startsWith('/api/') || rawPath.includes('\\')) return false;
  const segments = rawPath.slice('/api/'.length).split('/');
  const [family, ...rest] = segments;
  if (family === undefined || family.includes('%')) return false;
  let tail: string[];
  if (family === 'web') {
    if (rest[0] !== 'v1') return false;
    tail = rest.slice(1);
  } else if (API_FAMILIES.has(family)) {
    tail = rest;
  } else {
    return false;
  }
  // No trailing or doubled slash: every remaining segment must be nonempty and safe.
  return tail.every(safeSegment);
}

function rawPathname(request: NextRequest): string {
  const url = request.url;
  const start = url.indexOf('/', url.indexOf('//') + 2);
  if (start < 0) return '';
  const end = url.search(/[?#]/);
  return url.slice(start, end < 0 ? undefined : end);
}

function refuse(status: 404 | 503): NextResponse {
  return new NextResponse(null, { status, headers: { 'cache-control': 'no-store' } });
}

function admitApi(request: NextRequest): NextResponse {
  const artifact = process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE;
  // Release serves no direct /api; never reaches an upstream.
  if (artifact === 'release-edge') return refuse(404);
  const binding = resolveRuntimeBinding(artifact, process.env);
  if (!binding.ok) return refuse(503);
  if (!binding.browserRewrite) return refuse(404);
  if (!admittedApiPath(rawPathname(request))) return refuse(404);
  return NextResponse.next();
}

/**
 * Native proxy. API paths: fail-closed admission before the config rewrite.
 * Private pages: expose the requested path to SSR so requireViewer can preserve a safe
 * post-sign-in destination. Does not authorize access.
 */
export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) return admitApi(request);
  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, `${pathname}${request.nextUrl.search}`);
  return NextResponse.next({
    request: { headers },
  });
}

export const config = {
  matcher: [
    '/api',
    '/api/:path*',
    '/stories',
    '/stories/:path*',
    '/play/:path*',
    '/chamber',
    '/chamber/:path*',
    '/control',
    '/control/:path*',
  ],
};
