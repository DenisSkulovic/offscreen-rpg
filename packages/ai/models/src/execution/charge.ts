// MOD-42: what a possibly sent step cost, stated at once from the reply and the route's prices. Nothing is read from
// the supplier; an estimate is corrected later from its record.
import type { UnitPrices } from './quote.js';
import { validateUsdDecimalLexeme } from './usd-decimal.js';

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
  /** The tokens at the prices, even above the reservation, when the counts allow. */
  readonly ratedUsd?: string;
}

/** Statuses with which the supplier refuses a request before doing any work. */
const REFUSED = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

/** Prices are micro-USD per million tokens, so tokens times price counts 10^-12 USD. */
const SCALE = 12;

const usd = (units: bigint): string => {
  const digits = units.toString().padStart(SCALE + 1, '0');
  return `${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`;
};

/**
 * Where a stated cost stands against the reservation: `unusable` when it is not a USD decimal, or
 * is zero while the prices are not.
 */
function standingOf(
  cost: string,
  reservedMicrousd: bigint,
  free: boolean,
): 'within' | 'above' | 'unusable' {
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

function rate(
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
  return usd(
    (BigInt(input) - cached) * inputPrice +
      cached * cachedPrice +
      BigInt(output) * BigInt(prices.outputMicrousdPerMillionTokens),
  );
}

/** A step that used nothing costs nothing only where nothing is priced. */
const isFree = (prices: UnitPrices) =>
  BigInt(prices.inputMicrousdPerMillionTokens) === 0n &&
  BigInt(prices.outputMicrousdPerMillionTokens) === 0n;

/** The estimate where no stated cost is taken; it never exceeds what was reserved. */
const estimateOf = (
  rated: string | undefined,
  reservedMicrousd: bigint,
  stated: ReturnType<typeof standingOf>,
): string =>
  stated !== 'above' &&
  rated !== undefined &&
  standingOf(rated, reservedMicrousd, true) === 'within'
    ? rated
    : usd(reservedMicrousd * 1_000_000n);

export function chargeOf(
  prices: UnitPrices,
  reservedMicrousd: bigint,
  reply: SupplierReply,
): Charge {
  if (reply.status !== undefined && REFUSED.has(reply.status)) {
    return {
      costUsd: '0',
      basis: reply.effectId === undefined ? 'reported' : 'estimated',
    };
  }
  const rated = rate(prices, reply.usage);
  const beside = rated !== undefined && { ratedUsd: rated };
  const stated =
    reply.cost === undefined
      ? 'unusable'
      : standingOf(reply.cost, reservedMicrousd, isFree(prices));
  if (reply.cost !== undefined && stated === 'within') {
    return { costUsd: reply.cost, basis: 'reported', ...beside };
  }
  const costUsd = estimateOf(rated, reservedMicrousd, stated);
  return { costUsd, basis: 'estimated', ...beside };
}
