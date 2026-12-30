// SP-400, SP-401: the words of a proposal are mended before anything judges them. A path is an address and
// is left as it came. SP-395, SP-396: a look is taken as far as it can be, and never refused.
import type { z } from 'zod';
import {
  plainStyle,
  sceneValues,
  styleValues,
} from '../../schemas/look.schema.js';
import { MAX_TITLE } from '../../schemas/proposal.schema.js';
import { optionSchema } from '../../schemas/shapes.schema.js';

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

/** What was given as a passage's pictures, which Illustrations alone reads (SP-417). */
export const picturesOf = (input: unknown): unknown =>
  isRecord(input) ? input.pictures : undefined;

/**
 * A passage's proposal with its title, its options and a passage given as text mended. Any other
 * `ends` than `true` is left out (SP-431, SP-440).
 */
export function tidyProposal(input: unknown): unknown {
  if (!isRecord(input)) {
    return input;
  }
  // The pictures are not judged: they are read by themselves and refuse nothing (SP-417).
  const { title, passage, options, ends, pictures: _, ...rest } = input;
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
    ...(ends === true && { ends }),
  };
}

/** What was taken of a part of a look, and how many of its values were not taken as given. */
interface Taken {
  readonly value: unknown;
  readonly replaced: number;
}

/** Each value by itself; a field that is not listed is left out. */
function takeFields(
  given: Record<string, unknown>,
  values: Readonly<Record<string, z.ZodType>>,
  fallbacks: Readonly<Record<string, unknown>>,
): Taken & { readonly value: Record<string, unknown> } {
  const value = Object.fromEntries(
    Object.entries(values).map(([name, form]) => [
      name,
      form.safeParse(given[name]).success ? given[name] : fallbacks[name],
    ]),
  );
  const replaced = Object.entries(given).filter(
    ([name, asked]) => !Object.hasOwn(value, name) || value[name] !== asked,
  ).length;
  return { value, replaced };
}

/** SP-395: a style that is no object is none. */
function takeStyle(style: unknown): Taken {
  if (!isRecord(style)) {
    return { value: undefined, replaced: style === undefined ? 0 : 1 };
  }
  return takeFields(style, styleValues, plainStyle);
}

/** SP-396: without one usable color a scene is left out, so that the last one goes on. */
function takeScene(scene: unknown): Taken {
  if (scene === undefined || scene === 'neutral') {
    return { value: scene, replaced: 0 };
  }
  const given = isRecord(scene) ? scene : {};
  const usable = (name: 'base' | 'second' | 'light') =>
    sceneValues[name].safeParse(given[name]).data;
  const base = usable('base') ?? usable('second') ?? usable('light');
  if (base === undefined) {
    return { value: undefined, replaced: 1 };
  }
  const { value, replaced } = takeFields(given, sceneValues, {
    base,
    second: base,
    light: base,
    direction: sceneValues.direction.options[0],
    spread: sceneValues.spread.options[0],
    haze: sceneValues.haze.options[0],
    texture: sceneValues.texture.options[0],
  });
  const missing = Object.keys(sceneValues).filter(
    (name) => !Object.hasOwn(given, name),
  ).length;
  return { value, replaced: replaced + missing };
}

/** An option with its label, its risk and what its style comes to. */
function takeOption(option: unknown): Taken {
  if (!isRecord(option)) {
    return { value: option, replaced: 0 };
  }
  const { style, ...words } = option;
  const known = Object.entries(words).filter(([name]) =>
    Object.hasOwn(optionSchema.shape, name),
  );
  const taken = takeStyle(style);
  return {
    value: {
      ...Object.fromEntries(known),
      ...(taken.value !== undefined && { style: taken.value }),
    },
    replaced: taken.replaced + Object.keys(words).length - known.length,
  };
}

/**
 * A passage's proposal with its scene and styles as they are taken, and how many values were not
 * taken as given (SP-398). What is no list of options is left to the check.
 */
export function tidyLook(input: unknown): {
  readonly input: unknown;
  readonly replaced: number;
} {
  if (!isRecord(input)) {
    return { input, replaced: 0 };
  }
  const { scene, options, ...rest } = input;
  const taken = takeScene(scene);
  const listed = Array.isArray(options) ? options.map(takeOption) : undefined;
  return {
    input: {
      ...rest,
      ...(taken.value !== undefined && { scene: taken.value }),
      ...(options !== undefined && {
        options: listed?.map((option) => option.value) ?? options,
      }),
    },
    replaced: (listed ?? []).reduce(
      (sum, option) => sum + option.replaced,
      taken.replaced,
    ),
  };
}
