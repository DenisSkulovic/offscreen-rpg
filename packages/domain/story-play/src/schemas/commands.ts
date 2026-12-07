import { z } from 'zod';

/*
 * The quote and command bodies of FSX §4, and the problem body of §4.1. Ids that are path
 * parameters are not body fields, and the quote token carries the consent. The admission
 * composers parse with these same definitions.
 */

export const OPENING_POLICIES = ['continue', 'hold'] as const;

export const quoteTokenSchema = z.string().min(1).max(4096);

const MAX_MICROUSD = 9_223_372_036_854_775_807n;

/** A decimal micro-USD amount. */
export const microusdSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => BigInt(value) <= MAX_MICROUSD);

export const phaseCapsSchema = z.strictObject({
  initialization: microusdSchema.optional(),
  opening: microusdSchema.optional(),
  continuation: microusdSchema.optional(),
});

const quoteFields = {
  quoteToken: quoteTokenSchema,
  phaseCaps: phaseCapsSchema,
  total: microusdSchema,
  expiresAt: z.iso.datetime(),
};

/**
 * The quote's `effectiveSelection` as the browser holds it: submitted back unchanged. Only
 * its kind is read here; the server validates the whole selection.
 */
export const echoedSelectionSchema = z.looseObject({
  kind: z.enum(['custom', 'prepared']),
});
export type EchoedSelection = z.infer<typeof echoedSelectionSchema>;

/** `200` of `POST /stories/launch-quotes`. */
export const launchQuoteResponseSchema = z.strictObject({
  launchId: z.uuid(),
  ...quoteFields,
  effectiveSelection: echoedSelectionSchema,
});
export type LaunchQuoteResponse = z.infer<typeof launchQuoteResponseSchema>;

/** Body of `PUT /stories/launches/:launchId`. */
export const launchRequestSchema = z.strictObject({
  selection: echoedSelectionSchema,
  quoteToken: quoteTokenSchema,
  openingPolicy: z.enum(OPENING_POLICIES).default('continue'),
});
export type LaunchRequest = z.input<typeof launchRequestSchema>;

const decisionTuple = {
  expectedPublicationId: z.uuid(),
  optionOrdinal: z.int().min(0).max(2_147_483_647),
};
const openingStartTuple = { expectedFoundationId: z.uuid() };
const retryTuple = { expectedAttemptId: z.uuid() };

const commandKey = z.string().min(1).max(128);

/** Body of `POST /stories/:storyId/quotes`. */
export const commandQuoteSchema = z.discriminatedUnion('purpose', [
  z.strictObject({
    purpose: z.literal('decision'),
    commandKey,
    tuple: z.strictObject(decisionTuple),
  }),
  z.strictObject({
    purpose: z.literal('opening-start'),
    commandKey,
    tuple: z.strictObject(openingStartTuple),
  }),
  z.strictObject({
    purpose: z.literal('retry'),
    commandKey,
    tuple: z.strictObject(retryTuple),
  }),
]);
export type CommandQuoteRequest = z.infer<typeof commandQuoteSchema>;

/** `200` of `POST /stories/:storyId/quotes`. */
export const commandQuoteResponseSchema = z.strictObject({
  commandKey,
  ...quoteFields,
});
export type CommandQuoteResponse = z.infer<typeof commandQuoteResponseSchema>;

/** Body of `PUT /stories/:storyId/decisions/:operationId`. */
export const decisionRequestSchema = z.strictObject({
  quoteToken: quoteTokenSchema,
  ...decisionTuple,
});
export type DecisionRequest = z.infer<typeof decisionRequestSchema>;

/** Body of `PUT /stories/:storyId/opening-start/:operationId`. */
export const openingStartRequestSchema = z.strictObject({
  quoteToken: quoteTokenSchema,
  ...openingStartTuple,
});
export type OpeningStartRequest = z.infer<typeof openingStartRequestSchema>;

/** Body of `PUT /stories/:storyId/retries/:operationId`. */
export const retryRequestSchema = z.strictObject({
  quoteToken: quoteTokenSchema,
  ...retryTuple,
});
export type RetryRequest = z.infer<typeof retryRequestSchema>;

/**
 * The `application/problem+json` body of a refusal. `certainAfter` (FSX §5.1) accompanies
 * only `launch_unknown`: the time from which absence of the launch can be proven.
 */
export const problemSchema = z
  .strictObject({
    type: z.literal('about:blank'),
    title: z.string().optional(),
    status: z.int().min(400).max(599),
    code: z.string().min(1).max(64),
    certainAfter: z.iso.datetime().optional(),
  })
  .refine(
    ({ code, certainAfter }) =>
      certainAfter === undefined || code === 'launch_unknown',
    {
      message: 'certainAfter belongs to launch_unknown',
      path: ['certainAfter'],
    },
  );
export type Problem = z.infer<typeof problemSchema>;
