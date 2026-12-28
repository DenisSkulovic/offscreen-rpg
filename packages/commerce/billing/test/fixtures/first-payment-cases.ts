// A first payment: the account has no Customer yet, and Stripe makes it.
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  CUSTOMER,
  inFlight,
  inMinutes,
  mapping,
  moves,
  operationRow,
  owner,
  projected,
  projectedInvoice,
  synced,
  ticket,
  USER,
} from './facts.js';
import { makeOpen, refused, SUBSCRIPTIONS } from './membership-cases.js';

const READ = 'GET /v1/checkout/sessions/cs_gone';

/** The claim to read the open session, which one of the refreshes that meet gets. */
function makeSessionClaim(claimed: boolean): ExpectedStatement {
  return {
    statement: /^update "billing_operation" set "session_read_at" = now\(\)/,
    answer: claimed ? [{ id: 'claimed' }] : [],
  };
}

/** What a refresh reads of an account without a Customer, with its checkout in flight. */
function makeFacts(
  checkout: Parameters<typeof inFlight>[0],
  ...rest: readonly ExpectedStatement[]
): readonly ExpectedStatement[] {
  return [
    { ...mapping(null), times: 2 },
    { ...inFlight(checkout), times: 2 },
    SUBSCRIPTIONS,
    ...rest,
  ];
}

const open = makeOpen({ expiresAt: inMinutes(50) });

/** What a refresh does with the checkout in flight of an account without a Customer. */
export const FIRST_PAYMENT_REFRESHES = [
  {
    checkout: 'and without a checkout, Stripe is not called',
    facts: makeFacts(undefined),
    failing: [],
    seen: { unconfirmed: false, asked: [], logged: [] },
  },
  {
    checkout: 'the open session is read long before it expires, and applied',
    facts: makeFacts(open, makeSessionClaim(true), moves('expired')),
    failing: [],
    seen: { unconfirmed: false, asked: [READ], logged: [] },
  },
  {
    checkout: 'a session another refresh has just read is not read again',
    facts: makeFacts(open, makeSessionClaim(false)),
    failing: [],
    seen: { unconfirmed: true, asked: [], logged: [] },
  },
  {
    checkout: 'a session Stripe does not give is logged',
    facts: makeFacts(open, makeSessionClaim(true)),
    failing: ['/v1/checkout/sessions'],
    seen: {
      unconfirmed: true,
      asked: [READ],
      logged: [refused('retry_later')],
    },
  },
  {
    checkout: 'a pending checkout is sent again',
    facts: makeFacts(operationRow(), moves('open')),
    failing: [],
    seen: {
      unconfirmed: false,
      asked: ['POST /v1/checkout/sessions'],
      logged: [],
    },
  },
];

/** The Customer is linked, unless the account has a link. */
const LINKED: ExpectedStatement = {
  statement: /insert into\s+billing_customer/i,
  values: [USER, CUSTOMER],
};

/** An invoice whose subscription links the Customer, so that both are then projected. */
export const INVOICE_OF_FIRST_PAYMENT: readonly ExpectedStatement[] = [
  { ...ticket, times: 2 },
  { ...owner(null), times: 2 },
  LINKED,
  mapping(),
  { ...owner(), times: 3 },
  projected('sub_1', USER),
  { ...projectedInvoice('in_2', USER), times: 2 },
];

/** A subscription of a Customer without a link, whose account has another Customer linked. */
export const LINK_MOVES = [
  {
    subscription: 'active',
    link: 'moves, once the linked Customer was listed from Stripe',
    facts: [
      { ...ticket, times: 2 },
      owner(null),
      LINKED,
      mapping('cus_earlier'),
      { ...synced, values: ['cus_earlier'] },
      { statement: /update billing_customer as linked/i, values: [CUSTOMER] },
      { ...owner(), times: 2 },
      projected('sub_1', USER),
      projectedInvoice('in_2', USER),
    ],
    outcome: 'synced',
    asked: ['/v1/subscriptions/sub_1', '/v1/subscriptions'],
  },
  {
    subscription: 'canceled',
    link: 'stays',
    facts: [ticket, { ...owner(null), times: 2 }, LINKED],
    outcome: 'unmapped_customer',
    asked: ['/v1/subscriptions/sub_1'],
  },
] as const;
