import 'server-only';

const REQUEST_TIMEOUT_MS = 10_000;

export type LoadCanInspectInput = {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
};

/**
 * Whether the workbench exists for this user. A 404 means the deployment has no dev routes.
 * Any other failure is an outage and throws; it is never read as a grant.
 */
export async function loadCanInspect({
  apiOrigin,
  cookie,
  ownerTag,
}: LoadCanInspectInput): Promise<boolean> {
  const response = await fetch(`${apiOrigin}/api/dev/capabilities`, {
    headers: { cookie, 'X-Offscreen-Owner': ownerTag },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 404) {
    return false;
  }
  if (response.status !== 200) {
    throw new Error('Capabilities unavailable');
  }
  const body = (await response.json()) as { inspect?: unknown } | null;
  return body?.inspect === true;
}
