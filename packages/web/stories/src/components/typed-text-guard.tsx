'use client';

import { useTypedTextGuard } from '../hooks/use-typed-text-guard';

/** On every page of an account: what another one wrote leaves the tab (STW-101). */
export function TypedTextGuard({ accountTag }: { accountTag: string }) {
  useTypedTextGuard(accountTag);
  return null;
}
