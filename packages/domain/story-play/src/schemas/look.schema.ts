import { z } from 'zod';
import { optionSchema } from './shapes.schema.js';

/** The values of a scene and of an option's style, the plain one first (SP-385, SP-386). */
const DIRECTIONS = ['above', 'below', 'left', 'right', 'around'] as const;
const SPREADS = ['soft', 'focused'] as const;
const HAZES = ['none', 'faint', 'dense'] as const;
const TEXTURES = ['smooth', 'grainy', 'rough', 'organic'] as const;
const TONES = [
  'plain',
  'red',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
] as const;
const SYMBOLS = [
  'none',
  'combat',
  'talk',
  'trade',
  'travel',
  'search',
  'mystery',
  'rest',
  'craft',
] as const;

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** The values of a scene, told to the model and held in every form of a passage from here. */
export const sceneValues = {
  base: color,
  second: color,
  light: color,
  direction: z.enum(DIRECTIONS),
  spread: z.enum(SPREADS),
  haze: z.enum(HAZES),
  texture: z.enum(TEXTURES),
};

/** The values of an option's style. */
export const styleValues = {
  tone: z.enum(TONES),
  glow: z.boolean(),
  symbol: z.enum(SYMBOLS),
};

/** The style of an option that has none of its own (SP-386). */
export const plainStyle = {
  tone: TONES[0],
  glow: false,
  symbol: SYMBOLS[0],
};

/** A scene as a read gives it; a passage without one is neutral (SP-390). */
export const sceneSchema = z.strictObject(sceneValues);
export type Scene = z.infer<typeof sceneSchema>;

const styleSchema = z.strictObject(styleValues);

/** An option as a read gives it; a style that the reader does not know is none (SPW-114). */
export const styledOptionSchema = optionSchema.extend({
  style: styleSchema.optional().catch(undefined),
});
export type StyledOption = z.infer<typeof styledOptionSchema>;

/**
 * An option as it is sealed or stored: a value that its style lacks is the first of its list, a
 * style with an unknown one is none, and an unknown field of a style is ignored (SP-386, SP-391).
 */
export const storedOptionSchema = z.strictObject({
  ...optionSchema.shape,
  style: z
    .object({
      tone: styleValues.tone.default(plainStyle.tone),
      glow: styleValues.glow.default(plainStyle.glow),
      symbol: styleValues.symbol.default(plainStyle.symbol),
    })
    .optional()
    .catch(undefined),
});
