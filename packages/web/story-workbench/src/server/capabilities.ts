import 'server-only';
import { problemSchema } from '@offscreen/story-play/renewal/schemas';
import { ApiError, requestJson } from '@offscreen/web-http/server';

export interface LoadCanInspectInput {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
}

/** The body of `GET /api/dev/capabilities`; only the inspection grant is read here. */
const capabilitiesSchema = {
  safeParse: (value: unknown) => {
    const inspect =
      typeof value === 'object' && value !== null && 'inspect' in value
        ? value.inspect
        : undefined;
    return typeof inspect === 'boolean'
      ? { success: true as const, data: inspect }
      : { success: false as const };
  },
};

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
    return await requestJson({
      origin: apiOrigin,
      cookie,
      ownerTag,
      path: '/api/dev/capabilities',
      schema: capabilitiesSchema,
      problemSchema,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return false;
    }
    throw error;
  }
}
