import { NextResponse, type NextRequest } from 'next/server';
import { resolveRuntimeBinding } from '@/src/server/web-profile';

/** API families admitted for local/dev forwarding (deployment contract). */
const API_FAMILIES: ReadonlySet<string> = new Set(['me', 'auth', 'health']);

function safeSegment(segment: string): boolean {
  if (segment === '') return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return false;
  }
  if (decoded === '' || decoded === '.' || decoded === '..') return false;
  return !/[\u0000-\u001f\u007f%/\\]/.test(decoded);
}

function admittedApiPath(rawPath: string): boolean {
  if (!rawPath.startsWith('/api/') || rawPath.includes('\\')) return false;
  const segments = rawPath.slice('/api/'.length).split('/');
  const [family, ...rest] = segments;
  if (family === undefined || family.includes('%')) return false;
  if (!API_FAMILIES.has(family)) return false;
  return rest.every(safeSegment);
}

function rawPathname(request: NextRequest): string {
  const url = request.url;
  const start = url.indexOf('/', url.indexOf('//') + 2);
  if (start < 0) return '';
  const end = url.search(/[?#]/);
  return url.slice(start, end < 0 ? undefined : end);
}

function refuse(status: 404 | 503): NextResponse {
  return new NextResponse(null, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}

function admitApi(request: NextRequest): NextResponse {
  const artifact = process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE;
  if (artifact === 'release-edge') return refuse(404);
  const binding = resolveRuntimeBinding(artifact, process.env);
  if (!binding.ok) return refuse(503);
  if (!binding.browserRewrite) return refuse(404);
  if (!admittedApiPath(rawPathname(request))) return refuse(404);
  return NextResponse.next();
}

/** API paths: fail-closed admission before config rewrite. */
export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return admitApi(request);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/api', '/api/:path*'],
};