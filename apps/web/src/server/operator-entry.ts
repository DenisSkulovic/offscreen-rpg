import 'server-only';

import { loadAdminEntry } from '@offscreen/admin-web/server';
import { notFound } from 'next/navigation';
import { apiRequest } from './api-request';
import { requireUser } from './session';

/** The operator a Control page is for. `undefined`: it cannot be told just now. */
export async function requireOperator() {
  const { id, ownerTag, accountTag } = await requireUser();
  const entry = await loadAdminEntry({ ...(await apiRequest()), ownerTag });
  if (entry.status === 'denied') {
    notFound();
  }
  return entry.status === 'unavailable'
    ? undefined
    : { id, ownerTag, accountTag, me: entry.me };
}
