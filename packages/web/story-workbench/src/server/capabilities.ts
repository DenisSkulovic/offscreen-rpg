import 'server-only';
import { z } from 'zod';
import { problemSchema } from '@offscreen/web-http';
import { ApiError, requestJson } from '@offscreen/web-http/server';

export interface LoadCanInspectInput {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
}

/** The body of `GET /api/dev/capabilities`; only the inspection grant is read here. */
const capabilitiesSchema = z.object({ inspect: z.boolean() });

/**
 * Whether the workbench exists for this user. A 404 means the deployment has no dev routes.
 * Any other status, a deadline or a malformed body throws; it is never read as a grant.
 */
export async function loadCanInspect({
  apiOrigin,
  cookie,
  ownerTag,
}: LoadCanInspectInput): Promise<boolean> {
  try {
    const { inspect } = await requestJson({
      origin: apiOrigin,
      cookie,
      ownerTag,
      path: '/api/dev/capabilities',
      schema: capabilitiesSchema,
      problemSchema,
    });
    return inspect;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return false;
    }
    throw error;
  }
}
