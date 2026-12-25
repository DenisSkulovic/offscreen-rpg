import type { UnitPrices } from '../step/quote.rules.js';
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

type Standing = 'within' | 'above' | 'unusable';

/** Statuses with which the supplier refuses a request before doing any work (MOD-66). */
const REFUSED = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

/** Prices are micro-USD per million tokens, so tokens times price counts 10^-12 USD. */
const SCALE = 12;

/** What a possibly sent step cost, stated at once; an estimate is corrected later from the supplier's record (MOD-42, MOD-161). */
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
  const rated = rateTokens(prices, supplier.usage);
  const stated =
    supplier.cost === undefined
      ? 'unusable'
      : judgeCost(supplier.cost, reservedMicrousd, isFree(prices));
  if (supplier.cost !== undefined && stated === 'within') {
    return { costUsd: supplier.cost, basis: 'reported' };
  }
  const costUsd = estimateCost(rated, reservedMicrousd, stated);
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
 * Where a stated cost stands against the reservation: `unusable` when it is not a USD decimal, or
 * is zero while the prices are not.
 */
function judgeCost(
  cost: string,
  reservedMicrousd: bigint,
  free: boolean,
): Standing {
  try {
    validateUsdDecimalLexeme(cost);
  } catch {
    return 'unusable';
  }
  const [mantissa = '', exponent = '0'] = cost.toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  const coefficient = BigInt(whole + fraction);
  // coefficient * 10^shift micro-USD
  const shift = BigInt(exponent) - BigInt(fraction.length) + 6n;
  const within =
    shift >= 0n
      ? coefficient * 10n ** shift <= reservedMicrousd
      : coefficient <= reservedMicrousd * 10n ** -shift;
  if (!within) {
    return 'above';
  }
  return coefficient > 0n || free ? 'within' : 'unusable';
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

/** The estimate where no stated cost is taken; it never exceeds what was reserved (MOD-68, MOD-70, MOD-166). */
function estimateCost(
  rated: string | undefined,
  reservedMicrousd: bigint,
  stated: Standing,
): string {
  return stated !== 'above' &&
    rated !== undefined &&
    judgeCost(rated, reservedMicrousd, true) === 'within'
    ? rated
    : toUsd(reservedMicrousd * 1_000_000n);
}

function toUsd(units: bigint): string {
  const digits = units.toString().padStart(SCALE + 1, '0');
  return `${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`;
}
