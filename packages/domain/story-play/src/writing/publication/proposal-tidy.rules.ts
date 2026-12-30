// SP-400, SP-401: the words of a proposal are mended before anything judges them. A path is an address and
// is left as it came.
import { MAX_TITLE } from '../../schemas/proposal.schema.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Without NUL, and U+FFFD for half of a character pair: what PostgreSQL can store. */
const tidyWords = (value: unknown): unknown =>
  typeof value === 'string' ? value.replaceAll('\0', '').toWellFormed() : value;

/** The fields named, or all of them, tidied; a value that is no object is left to the check. */
function tidyFields(value: unknown, named?: string): unknown {
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [
          key,
          named === undefined || key === named ? tidyWords(inner) : inner,
        ]),
      )
    : value;
}

/** At most the bound, never half of a character; none when nothing but space is left. */
function tidyTitle(value: unknown): unknown {
  const words = tidyWords(value);
  if (typeof words !== 'string') {
    return words;
  }
  // A cut through a pair leaves its first half, which is the one unit that is not well formed.
  const cut = words.slice(0, MAX_TITLE);
  const whole = cut.isWellFormed() ? cut : cut.slice(0, -1);
  return whole.trim() === '' ? undefined : whole;
}

/** A passage's proposal with its title, its options and a passage given as text mended. */
export function tidyProposal(input: unknown): unknown {
  if (!isRecord(input)) {
    return input;
  }
  const { title, passage, options, ...rest } = input;
  const kept = tidyTitle(title);
  return {
    ...rest,
    ...(kept !== undefined && { title: kept }),
    ...(passage !== undefined && { passage: tidyFields(passage, 'text') }),
    ...(options !== undefined && {
      options: Array.isArray(options)
        ? options.map((option) => tidyFields(option))
        : options,
    }),
  };
}
