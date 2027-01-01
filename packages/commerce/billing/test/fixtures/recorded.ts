import type { measurements } from '@offscreen/observability/testing';

/** The operation and outcome of every call that was recorded. */
export async function recorded(collect: ReturnType<typeof measurements>) {
  const points = await collect();
  return points.map(({ attributes, count }) => ({
    operation: attributes['offscreen.billing.stripe.operation'],
    outcome: attributes['offscreen.billing.stripe.outcome'],
    count,
  }));
}
