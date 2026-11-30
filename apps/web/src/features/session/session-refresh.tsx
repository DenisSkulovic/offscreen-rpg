'use client';

import { useOwnerRenewalRegistration } from './owner-page-boundary';

/**
 * Registers ordinary renewal with the keyed owner coordinator. Scheduling,
 * cooldown, dedupe and settlement live in the provider; this component owns no
 * timer, mutation, fetch or navigation.
 */
export function SessionRefresh({
  redirectOnExpiry = true,
}: {
  redirectOnExpiry?: boolean;
}) {
  useOwnerRenewalRegistration(redirectOnExpiry);
  return null;
}
