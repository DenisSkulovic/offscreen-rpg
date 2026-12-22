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
  /** The tokens at the prices, beside a reported cost. */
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

/** Whether the text is a USD decimal within the reservation, positive unless the prices are zero. */
function acceptable(
  cost: string,
  reservedMicrousd: bigint,
  free: boolean,
): boolean {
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
  const within =
    shift >= 0n
      ? coefficient * 10n ** shift <= reservedMicrousd
      : coefficient <= reservedMicrousd * 10n ** -shift;
  return within && (coefficient > 0n || free);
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
  const free =
    BigInt(prices.inputMicrousdPerMillionTokens) === 0n &&
    BigInt(prices.outputMicrousdPerMillionTokens) === 0n;
  if (
    reply.cost !== undefined &&
    acceptable(reply.cost, reservedMicrousd, free)
  ) {
    return {
      costUsd: reply.cost,
      basis: 'reported',
      ...(rated !== undefined && { ratedUsd: rated }),
    };
  }
  // An estimate never exceeds what was reserved.
  const costUsd =
    rated !== undefined && acceptable(rated, reservedMicrousd, true)
      ? rated
      : usd(reservedMicrousd * 1_000_000n);
  return { costUsd, basis: 'estimated' };
}
