import { NextResponse, type NextRequest } from 'next/server';
import {
  REQUESTED_PATH_HEADER,
  requestedPath,
} from './src/server/requested-path';

/**
 * Gives each page its own nonce-based Content Security Policy, as the Next.js CSP guide does.
 * Next reads the policy from the request and puts the nonce on its own scripts; the root
 * layout renders dynamically so that every page carries it.
 */
export function proxy(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return forwardToApi(request);
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(
    nonce,
    process.env.NODE_ENV === 'development',
  );
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  // Set here, so a value the browser sent is replaced (WEB-57).
  headers.set(REQUESTED_PATH_HEADER, requestedPath(request.nextUrl));
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

const TRACE_CONTEXT = ['traceparent', 'tracestate', 'baggage'];

/**
 * Development forwards `/api` to the API (next.config.ts). Only Web's own server may set the
 * trace an API request joins, so the browser's trace context is removed first (WEB-55). In
 * release the gateway routes `/api` and this never runs for it.
 */
function forwardToApi(request: NextRequest): NextResponse {
  if (process.env.NODE_ENV !== 'development') {
    return NextResponse.next();
  }
  const headers = new Headers(request.headers);
  for (const name of TRACE_CONTEXT) {
    headers.delete(name);
  }
  return NextResponse.next({ request: { headers } });
}

function contentSecurityPolicy(nonce: string, development: boolean): string {
  return [
    "default-src 'self'",
    // React's development build evaluates code for its debugging stacks.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    // Inline style attributes, which positioned components set, cannot carry a nonce.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const config = {
  matcher: [
    // Every forwarded API request, prefetches included (development only, see forwardToApi).
    '/api/:path*',
    {
      // Pages: not the API, static assets, the image optimizer or the probes.
      source: '/((?!api/|_next/static|_next/image|healthz/|favicon\\.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
