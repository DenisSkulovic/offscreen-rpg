export const dynamic = 'force-dynamic';

/** Ready while the server accepts requests. A server with invalid settings never starts (instrumentation-node.ts). */
export function GET(): Response {
  return Response.json(
    { status: 'ready' },
    { headers: { 'cache-control': 'no-store' } },
  );
}
