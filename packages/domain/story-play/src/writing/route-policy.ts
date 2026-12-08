import { z } from 'zod';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import {
  WRITER_POLICY,
  WRITER_PURPOSES,
  type WriterPurpose,
} from './policy.js';

/*
 * The money and provider side of the writer admission (the turn limits are
 * `WRITER_POLICY`). Everything that selects a provider or bounds money comes from one
 * route configuration passed by the composition root; there is no default.
 */

const WRITER_POLICY_VERSION = '1.0.0';
/** The version the writer composition binds its tools at. */
const TOOL_BINDING_VERSION = '1.0.0';
const MAX_MICROUSD = 9_223_372_036_854_775_807n;

const text = z.string().refine((value) => {
  const bytes = Buffer.byteLength(value, 'utf8');
  return bytes >= 1 && bytes <= 256;
}, '1..256 UTF-8 bytes');
const amount = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => BigInt(value) <= MAX_MICROUSD, 'out of bigint range');
const cap = amount.refine((value) => value !== '0', 'a cap is positive');

export const writerRouteConfigurationSchema = z.strictObject({
  routeId: text,
  routeVersion: text,
  providerId: text,
  modelId: text,
  issuer: text,
  billingNamespace: text,
  endpoint: text,
  priceVersion: text,
  unitPrices: z.strictObject({
    inputMicrousdPerMillionTokens: amount,
    outputMicrousdPerMillionTokens: amount,
  }),
  maxPhysicalDispatches: z.int().min(1).max(1000),
  maxOutputTokensPerStep: z.int().min(1).max(65_536),
  capMicrousd: z.strictObject({
    initialization: cap,
    opening: cap,
    continuation: cap,
  }),
});
export type WriterRouteConfiguration = z.infer<
  typeof writerRouteConfigurationSchema
>;

export interface WriterPurposePolicy extends Omit<
  WriterRouteConfiguration,
  'capMicrousd'
> {
  readonly writerPolicyVersion: string;
  readonly toolBindingVersion: string;
  readonly maxSteps: number;
  /** The cap of one admitted attempt of this purpose. */
  readonly capMicrousd: string;
  /** Usage stores and compares this digest; it holds no price. */
  readonly priceDigest: string;
}

export type WriterAdmissionPolicy = Readonly<
  Record<WriterPurpose, WriterPurposePolicy>
>;

/** Throws on an invalid route configuration. */
export function writerAdmissionPolicy(
  route: WriterRouteConfiguration,
): WriterAdmissionPolicy {
  const { capMicrousd, ...selected } =
    writerRouteConfigurationSchema.parse(route);
  const priceDigest = sha256Hex(
    canonicalIntentJson({
      routeId: selected.routeId,
      routeVersion: selected.routeVersion,
      providerId: selected.providerId,
      modelId: selected.modelId,
      priceVersion: selected.priceVersion,
      unitPrices: selected.unitPrices,
    }),
  );
  Object.freeze(selected.unitPrices);
  return Object.freeze(
    Object.fromEntries(
      WRITER_PURPOSES.map((purpose) => [
        purpose,
        Object.freeze({
          ...selected,
          writerPolicyVersion: WRITER_POLICY_VERSION,
          toolBindingVersion: TOOL_BINDING_VERSION,
          maxSteps: WRITER_POLICY.limits.maxSteps,
          capMicrousd: capMicrousd[purpose],
          priceDigest,
        }),
      ]),
    ) as Record<WriterPurpose, WriterPurposePolicy>,
  );
}
