// Arrange: memberships, bought through the public API and paid on the stand-in for Stripe.
import { expect } from '@playwright/test';
import { z } from 'zod';
import type { StackState } from '../support/state';
import type { Person } from './people';

const checkoutSchema = z.object({ url: z.string() });
const billingSchema = z.object({
  subscription: z
    .object({ status: z.string(), cancelAtPeriodEnd: z.boolean() })
    .nullable(),
});

const READS = { intervals: [50], timeout: 10_000 };

/** What the application knows of the person's subscription; Stripe's notices change it a moment later. */
export async function readSubscription({ api }: Person) {
  const response = await api.get('/api/billing');
  return billingSchema.parse(await response.json()).subscription;
}

async function untilStatus(person: Person, status: string): Promise<void> {
  await expect
    .poll(async () => (await readSubscription(person))?.status, READS)
    .toBe(status);
}

/** Makes the person a member. */
export async function arrangeMembership(
  { stripeOrigin }: StackState,
  person: Person,
): Promise<void> {
  const checkout = await person.api.post('/api/billing/checkout', {});
  expect(checkout.status(), await checkout.text()).toBeLessThan(300);
  const { url } = checkoutSchema.parse(await checkout.json());
  await fetch(new URL(new URL(url).pathname, stripeOrigin), { method: 'POST' });
  // What the membership page asks when the person comes back.
  const refreshed = await person.api.post('/api/billing/refresh', {});
  expect(refreshed.status(), await refreshed.text()).toBeLessThan(300);
  expect((await readSubscription(person))?.status).toBe('active');
}

/** The member's next payment fails, which Stripe tells the application. */
export async function failRenewal(
  { stripeOrigin }: StackState,
  person: Person,
): Promise<void> {
  await fetch(new URL(`/e2e/failed-renewal/${person.userId}`, stripeOrigin), {
    method: 'POST',
  });
  await untilStatus(person, 'past_due');
}
