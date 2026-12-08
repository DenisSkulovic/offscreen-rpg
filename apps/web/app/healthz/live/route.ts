export const dynamic = 'force-dynamic';

/** Process liveness only. Never consults the profile, API origin or upstream. */
export function GET(): Response {
  return Response.json(
    { status: 'live' },
    { headers: { 'cache-control': 'no-store' } },
  );
}
