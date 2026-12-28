import type { UnitPrices } from '../../schemas/model-settings.schema.js';
import { validateUsdDecimalLexeme } from './usd-decimal.rules.js';

export interface SupplierReply {
  /** The response's HTTP status, when there was a response. */
  readonly status?: number;
  /** The cost text the supplier stated in its reply. */
  readonly cost?: string;
  readonly effectId?: string;
  readonly usage: {
    readonly input?: number;
    readonly output?: number;
    readonly cachedInput?: number;
  };
}

export interface Charge {
  /** Exact decimal USD. */
  readonly costUsd: string;
  readonly basis: 'reported' | 'estimated';
}

/** Statuses with which the supplier refuses a request before doing any work (MOD-66). */
const REFUSED = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

/** Prices are micro-USD per million tokens, so tokens times price counts 10^-12 USD. */
const SCALE = 12;

/** One billion US dollars: far above any call, far below what a 64-bit total holds (MOD-178). */
const MAX_AMOUNT_MICROUSD = 1_000_000_000_000_000n;

/** What a possibly sent step cost, stated at once; an estimate is corrected later from the supplier's record (MOD-42). */
export function decideCharge(
  prices: UnitPrices,
  reservedMicrousd: bigint,
  supplier: SupplierReply,
): Charge {
  if (supplier.status !== undefined && REFUSED.has(supplier.status)) {
    return {
      costUsd: '0',
      basis: supplier.effectId === undefined ? 'reported' : 'estimated',
    };
  }
  if (supplier.cost !== undefined && isTaken(supplier.cost, isFree(prices))) {
    return { costUsd: supplier.cost, basis: 'reported' };
  }
  const rated = rateTokens(prices, supplier.usage);
  const costUsd =
    rated !== undefined && isTaken(rated, true)
      ? rated
      : toUsd(reservedMicrousd * 1_000_000n);
  return { costUsd, basis: 'estimated' };
}

/** A step that used nothing costs nothing only where nothing is priced (MOD-163). */
function isFree(prices: UnitPrices): boolean {
  return [
    prices.inputMicrousdPerMillionTokens,
    prices.outputMicrousdPerMillionTokens,
    prices.cachedInputMicrousdPerMillionTokens ?? '0',
  ].every((price) => BigInt(price) === 0n);
}

/**
 * Whether a cost is booked as it is: a USD decimal within the cost bound, and zero only where
 * that is free (MOD-67, MOD-163, MOD-178). The reservation does not limit it.
 */
function isTaken(cost: string, free: boolean): boolean {
  try {
    validateUsdDecimalLexeme(cost);
  } catch {
    return false;
  }
  const [mantissa = '', exponent = '0'] = cost.toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  const coefficient = BigInt(whole + fraction);
  // coefficient * 10^shift micro-USD
  const shift = BigInt(exponent) - BigInt(fraction.length) + 6n;
  const held =
    shift >= 0n
      ? coefficient * 10n ** shift <= MAX_AMOUNT_MICROUSD
      : coefficient <= MAX_AMOUNT_MICROUSD * 10n ** -shift;
  return held && (coefficient > 0n || free);
}

/** The tokens at the prices, or undefined when a count is missing (MOD-69, MOD-164, MOD-165). */
function rateTokens(
  prices: UnitPrices,
  { input, output, cachedInput = 0 }: SupplierReply['usage'],
): string | undefined {
  if (input === undefined || output === undefined) {
    return undefined;
  }
  const cached = BigInt(Math.min(cachedInput, input));
  const inputPrice = BigInt(prices.inputMicrousdPerMillionTokens);
  const cachedPrice = BigInt(
    prices.cachedInputMicrousdPerMillionTokens ??
      prices.inputMicrousdPerMillionTokens,
  );
  return toUsd(
    (BigInt(input) - cached) * inputPrice +
      cached * cachedPrice +
      BigInt(output) * BigInt(prices.outputMicrousdPerMillionTokens),
  );
}

function toUsd(units: bigint): string {
  const digits = units.toString().padStart(SCALE + 1, '0');
  return `${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`;
}
