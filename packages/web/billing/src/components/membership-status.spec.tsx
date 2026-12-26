import { render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BillingView } from '@offscreen/billing/schemas';
import { active, activeSubscription, view } from '../../test/fixtures/views';
import { MembershipStatus } from './membership-status';

const attention =
  'Your membership needs attention: a payment failed or needs your action.';
const unpaid = (status: string) =>
  view({
    subscription: { ...activeSubscription, status },
    canSubscribe: false,
    canManage: true,
  });
const ended = view({
  subscription: { ...activeSubscription, status: 'canceled' },
  canManage: true,
});

const sentences: [string, BillingView, string][] = [
  ['not a member', view(), 'You are not a member.'],
  [
    'active',
    active,
    'Your membership is active. The current period ends on Mar 17, 2030.',
  ],
  [
    'cancelled at period end',
    {
      ...active,
      subscription: { ...activeSubscription, cancelAtPeriodEnd: true },
    },
    'Your membership is active. It ends on Mar 17, 2030.',
  ],
  [
    'active without a period end',
    {
      ...active,
      subscription: { ...activeSubscription, currentPeriodEnd: null },
    },
    'Your membership is active. The current period ends on an unknown date.',
  ],
  ['past due', unpaid('past_due'), attention],
  ['unpaid', unpaid('unpaid'), attention],
  ['incomplete', unpaid('incomplete'), attention],
  [
    'a checkout in progress',
    view({ checkoutInProgress: true }),
    'You have a checkout in progress. Subscribe to continue it.',
  ],
  ['ended', ended, 'Your membership has ended.'],
  [
    'neither active, failed nor ended',
    unpaid('paused'),
    'Your membership is not active.',
  ],
];

describe('MembershipStatus', () => {
  it.each(sentences)('BLW-2 BLW-10 BLW-11 %s', (_state, given, sentence) => {
    const { container } = render(<MembershipStatus view={given} />);
    expect(container.textContent).toBe(sentence);
  });

  it('BLW-11 the server names the zone of the date, so the browser repeats the same text', () => {
    expect(renderToString(<MembershipStatus view={active} />)).toContain(
      'Mar 17, 2030, UTC',
    );
  });
});
