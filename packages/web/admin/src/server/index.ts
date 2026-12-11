import 'server-only';

import {
  adminMeSchema,
  adminProblemSchema,
  type AdminMe,
} from '@offscreen/admin/schemas';
import { ApiError, requestJson } from '@offscreen/web-http/server';

export type AdminEntry =
  | { status: 'admitted'; me: AdminMe }
  | { status: 'denied' }
  | { status: 'unavailable' };

export interface LoadAdminEntryInput {
  apiOrigin: string;
  cookie: string;
  ownerTag: string;
}

/** Asks the API whether this session may open Control. Every Control page asks again. */
export async function loadAdminEntry({
  apiOrigin,
  cookie,
  ownerTag,
}: LoadAdminEntryInput): Promise<AdminEntry> {
  try {
    const me = await requestJson({
      origin: apiOrigin,
      cookie,
      ownerTag,
      path: '/api/admin/me',
      schema: adminMeSchema,
      problemSchema: adminProblemSchema,
    });
    if (!me.actions.includes('control.enter')) {
      return { status: 'denied' };
    }
    return { status: 'admitted', me };
  } catch (error) {
    // 404 is the answer of a host that has no Admin routes at all.
    const denied =
      error instanceof ApiError &&
      (error.status === 403 || error.status === 404);
    return { status: denied ? 'denied' : 'unavailable' };
  }
}
