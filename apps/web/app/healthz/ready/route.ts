import { resolveRuntimeBinding } from '@/src/server/web-profile';

export const dynamic = 'force-dynamic';

/** Ready iff the host profile binds an API origin. 503 only for an invalid binding; no API probe. */
export function GET(): Response {
  const binding = resolveRuntimeBinding(process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE, process.env);
  const headers = { 'cache-control': 'no-store' };
  if (!binding.ok) return Response.json({ status: 'unready' }, { status: 503, headers });
  return Response.json({ status: 'ready' }, { headers });
}
