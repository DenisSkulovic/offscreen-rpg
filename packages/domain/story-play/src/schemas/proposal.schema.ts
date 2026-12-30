import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import { CONTEXT_CAPS } from '@offscreen/agents/turn';
import { z } from 'zod';
import {
  sceneValues,
  storedOptionSchema,
  styleValues,
  type Scene,
  type StyledOption,
} from './look.schema.js';
import { takingPictures } from './pictures.rules.js';
import { optionSchema } from './shapes.schema.js';

/** SP-193: what one passage and one step may make the system store. */
export const PASSAGE_UNITS = 100_000;
const MAX_AT_HAND = 20;
/** SP-380. */
const MIN_SETUP_DOCUMENTS = 1;
const MAX_SETUP_DOCUMENTS = 64;
const MAX_PATH = 512;
/** SP-192. */
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 5;
export const MAX_TITLE = 200;

const pathSchema = z.string().min(1).max(MAX_PATH);
/** A Library path's rule is Document Collections' own, checked before the seal (SP-294). */
const libraryPathSchema = z.string().min(1);

const LIBRARY_PATH_FORM = `relative and slash-separated, with no leading or trailing slash, no empty, "." or ".." part, no backslash, colon or control character, at most ${String(DOCUMENT_LIMITS.pathUnits)} characters (${String(DOCUMENT_LIMITS.pathBytes)} bytes) and ${String(DOCUMENT_LIMITS.pathSegments)} parts, the last at most ${String(DOCUMENT_LIMITS.titleCharacters)} characters`;

/** SP-231: said of both parts that count toward it. */
const NEXT_INPUT = `The premise, this passage and the documents at hand together must fit ${String(CONTEXT_CAPS.inputBytes)} bytes, or the submission is refused.`;

const SETUP_COUNT = `a setup publishes at least ${String(MIN_SETUP_DOCUMENTS)} and at most ${String(MAX_SETUP_DOCUMENTS)} documents`;

/** SP-429, SP-430: each names both ways out of the refusal. */
const GIVE_OR_END = `give ${String(MIN_OPTIONS)} to ${String(MAX_OPTIONS)} options, or say ends: true if the tale is over`;
const END_OR_GO_ON =
  'leave out the options to end the story, or leave out ends to go on';

/** SP-432: the words that the task says (STL-101, STL-102), then that an ending is final. */
const ENDS =
  "A story may end. You are its writer, so you judge when: by what kind of story this is, what the premise and your instructions ask for, and what the participant's choices have led to. A choice may have consequences that end it, the death of the one the story is about among them; a plot may be resolved; an episode may close. If the premise asks for a story without an end, keep it going. To end it, submit a last passage with `ends` and without options. Otherwise offer the next intentions. An ended story is ended for good.";

/** SP-229: what `submit` tells the model about each part of a proposal. */
const ABOUT = {
  passage: `The passage, in Markdown: exactly what the participant reads, without a label or a heading that announces it, at most ${String(PASSAGE_UNITS)} characters: either its text, or the workspace file that holds it. ${NEXT_INPUT}`,
  passageFile: `The path of a workspace file you wrote that holds the passage, at most ${String(MAX_PATH)} characters.`,
  passageText: 'The passage itself, in Markdown.',
  title: `Optional title of the passage, at most ${String(MAX_TITLE)} characters.`,
  options: `The intentions offered to the participant after the passage: between ${String(MIN_OPTIONS)} and ${String(MAX_OPTIONS)} of them. Leave them out only with ends.`,
  publish:
    "Documents to put into the story's Library with this passage: new, revised, renamed or moved. Only workspace files listed here are kept for later passages. Documents already in the Library stay as they are: publish only new or changed ones. The passage is kept by itself and is not published. Empty to publish none.",
  publishFile: `The path of the workspace file you wrote, at most ${String(MAX_PATH)} characters.`,
  publishFrom:
    'To rename or move a document, give from: the Library path it has now, and do not list it in remove. Leave out file to keep its text.',
  setupPublish: `The documents the story rests on, ${String(MIN_SETUP_DOCUMENTS)} to ${String(MAX_SETUP_DOCUMENTS)} of them: all that the story's Library holds once this is published.`,
  setupPath: `The Library path to publish the file to, ${LIBRARY_PATH_FORM}, for example "characters/keeper.md"; its last part becomes the document's title. No document may also be the folder of another.`,
  setupAtHand: `Library paths of the documents whose full text you are given with the first passage, at most ${String(MAX_AT_HAND)}, each one that you publish here. The premise and these documents together must fit ${String(CONTEXT_CAPS.inputBytes)} bytes, or the submission is refused.`,
  publishPath: `The Library path to publish the file to, ${LIBRARY_PATH_FORM}, for example "characters/keeper.md"; its last part becomes the document's title. No document may also be the folder of another. A new path creates a document; the path of an existing one revises it with the file's full text.`,
  remove:
    "Library paths of existing documents to remove from the story's Library, each once and none of them also revised or moved. Empty to remove none.",
  atHand: `Library paths of the documents whose full text you are given with the next passage, at most ${String(MAX_AT_HAND)}. It replaces the whole list each time, so name again every document that should stay. Each must be in the Library once this submission is published. ${NEXT_INPUT}`,
} as const;

/** SP-392, SP-393: what `submit` tells the model about a look; every word is paid for on each call. */
const LOOK = {
  scene:
    'Optional: the colors and light around the passage on the page. Leave it out to keep the last scene, as usual; give a new one only at a real change of place or mood, or "neutral" for none.',
  base: 'Main color of the surroundings.',
  second: 'Their second color.',
  light: 'Color of a light.',
  direction: 'Where the light comes from.',
  spread: 'How wide it falls.',
  haze: 'A veil over the surroundings.',
  texture: 'A still pattern over them.',
  style:
    "Optional: how the option looks; give only what you want. The option's words must say everything that the style suggests, such as a danger: not everyone sees it.",
  tone: 'Color of the option.',
  glow: 'A soft light around it.',
  symbol: 'A small sign before its words.',
} as const;

const sceneForm = z.union([
  z.literal('neutral'),
  z.strictObject({
    base: sceneValues.base.describe(LOOK.base),
    second: sceneValues.second.describe(LOOK.second),
    light: sceneValues.light.describe(LOOK.light),
    direction: sceneValues.direction.describe(LOOK.direction),
    spread: sceneValues.spread.describe(LOOK.spread),
    haze: sceneValues.haze.describe(LOOK.haze),
    texture: sceneValues.texture.describe(LOOK.texture),
  }),
]);
const styleForm = z.strictObject({
  tone: styleValues.tone.describe(LOOK.tone).optional(),
  glow: styleValues.glow.describe(LOOK.glow).optional(),
  symbol: styleValues.symbol.describe(LOOK.symbol).optional(),
});

const { $schema: _scene, ...toldScene } = z.toJSONSchema(sceneForm);
const { $schema: _style, ...toldStyle } = z.toJSONSchema(styleForm);

const passageFileSchema = z.strictObject({
  file: pathSchema.describe(ABOUT.passageFile),
});
const publishEntrySchema = z.strictObject({
  file: pathSchema.describe(ABOUT.publishFile).optional(),
  from: libraryPathSchema.describe(ABOUT.publishFrom).optional(),
  path: libraryPathSchema.describe(ABOUT.publishPath),
});
const passageText = z.string().min(1);
/** A blank title is none (SP-401), so the call takes one and the check never meets it. */
const title = z.string();
/**
 * SP-394: the model is told the exact form of a scene and a style, and anything is taken in their
 * place, to be tidied before the check. So a wrong look never refuses the call.
 */
const scene = z
  .unknown()
  .optional()
  .meta({ ...toldScene, description: LOOK.scene });
const style = z
  .unknown()
  .optional()
  .meta({ ...toldStyle, description: LOOK.style });

/** An unknown field of an option reaches tidying, which leaves it out and counts it (SP-395). */
const options = z.array(
  z
    .looseObject({
      ...optionSchema.shape,
      style,
    })
    // It is told as before: these fields and no others.
    .meta({ additionalProperties: false }),
);
const atHand = z.array(libraryPathSchema);

/**
 * What `submit` accepts from the model, without the counts and sizes a passage may have, so a
 * proposal beyond a bound reaches the check and is refused as a correctable proposal (SP-286), not
 * rejected by the model's tool call. `checkProposal` applies the bounds.
 */
const toldSubmitSchema = z.strictObject({
  passage: z
    .union([
      passageFileSchema,
      z.strictObject({ text: passageText.describe(ABOUT.passageText) }),
    ])
    .describe(ABOUT.passage),
  title: title.describe(ABOUT.title).optional(),
  options: options.describe(ABOUT.options).optional(),
  // SP-431: anything may stand here, and tidying keeps only `true`.
  ends: z.unknown().optional().meta({ type: 'boolean', description: ENDS }),
  scene,
  publish: z.array(publishEntrySchema).describe(ABOUT.publish),
  remove: z.array(libraryPathSchema).describe(ABOUT.remove),
  atHand: atHand.describe(ABOUT.atHand),
});

export const submitInputSchema = takingPictures(toldSubmitSchema);

/** A tidied proposal's shape, without the counts and sizes a passage may have. */
export const proposalShapeSchema = toldSubmitSchema.extend({
  pictures: z.unknown().optional(),
  // Options that are left out are none.
  options: z.array(storedOptionSchema).prefault([]),
  ends: z.literal(true).optional(),
  scene: z
    .union([z.literal('neutral'), z.strictObject(sceneValues)])
    .optional(),
});

/**
 * The proposal of a passage that goes on, with the counts and sizes a passage may have (SP-192,
 * SP-193).
 */
export const proposalSchema = proposalShapeSchema.omit({ ends: true }).extend({
  passage: z
    .union([
      passageFileSchema,
      z.strictObject({
        text: passageText
          .refine((value) => value.length <= PASSAGE_UNITS, {
            error: 'a passage is at most 100,000 UTF-16 code units',
          })
          .describe(ABOUT.passageText),
      }),
    ])
    .describe(ABOUT.passage),
  title: title.min(1).max(MAX_TITLE).describe(ABOUT.title).optional(),
  publish: z
    .array(
      publishEntrySchema.refine(
        ({ file, from }) => file !== undefined || from !== undefined,
        {
          error:
            'name the workspace file that holds the text, or from to move a document unchanged',
        },
      ),
    )
    .describe(ABOUT.publish),
  options: z
    .array(storedOptionSchema)
    .min(MIN_OPTIONS, GIVE_OR_END)
    .max(MAX_OPTIONS)
    .prefault([]),
  atHand: atHand.max(MAX_AT_HAND).describe(ABOUT.atHand),
});

/** The same of a passage that ends its story: it offers nothing (SP-428, SP-429). */
export const endingProposalSchema = proposalSchema.extend({
  ends: z.literal(true),
  options: z.array(storedOptionSchema).max(0, END_OR_GO_ON).prefault([]),
});

const sealedShape = proposalSchema.extend({
  scene: z
    .union([z.literal('neutral'), z.object(sceneValues)])
    .optional()
    .catch(undefined),
  options: z.array(storedOptionSchema).min(MIN_OPTIONS).max(MAX_OPTIONS),
  publish: z.array(
    z.object({
      file: pathSchema.optional(),
      from: libraryPathSchema.optional(),
      path: libraryPathSchema,
    }),
  ),
});

/**
 * A proposal as it was sealed. A sealed attempt is published as it was sealed (SP-82), so a field
 * of a document to publish that a proposal no longer has is dropped, not refused. A scene that
 * this version does not know counts as left out.
 */
export const sealedProposalSchema = z.union([
  sealedShape,
  // A passage that ends its story (SP-440). Every release that can meet this form reads it (SP-441).
  sealedShape.extend({
    ends: z.literal(true),
    options: z.array(storedOptionSchema).max(0),
  }),
]);

const setupEntrySchema = z.strictObject({
  file: pathSchema.describe(ABOUT.publishFile),
  path: libraryPathSchema.describe(ABOUT.setupPath),
});

/** What `submit` accepts from the model in a setup: documents, and no passage (SP-359). */
export const setupInputSchema = z.strictObject({
  publish: z.array(setupEntrySchema).describe(ABOUT.setupPublish),
  atHand: atHand.describe(ABOUT.setupAtHand),
});

/** A setup's submission with its counts (SP-193, SP-380). */
export const setupSchema = setupInputSchema.extend({
  publish: z
    .array(setupEntrySchema)
    .min(MIN_SETUP_DOCUMENTS, SETUP_COUNT)
    .max(MAX_SETUP_DOCUMENTS, SETUP_COUNT)
    .describe(ABOUT.setupPublish),
  atHand: atHand.max(MAX_AT_HAND).describe(ABOUT.setupAtHand),
});

/** What a setup step submits: all the documents of the story's Library, and those at hand. */
export interface SetupProposal {
  readonly publish: readonly {
    readonly file: string;
    /** A setup sees an empty Library, so it has nothing to move. */
    readonly from?: undefined;
    readonly path: string;
  }[];
  readonly atHand: readonly string[];
}

/** What `submit` seals: of a setup step a setup, of any other a passage. */
export type Submission = Proposal | SetupProposal;

export interface Proposal {
  readonly passage: { readonly file: string } | { readonly text: string };
  readonly title?: string | undefined;
  readonly options: readonly StyledOption[];
  /** There only on a passage that ends its story (SP-440). */
  readonly ends?: true | undefined;
  /** Left out, the last scene goes on (SP-388). */
  readonly scene?: Scene | 'neutral' | undefined;
  readonly pictures?: unknown;
  readonly publish: readonly {
    readonly file?: string | undefined;
    readonly from?: string | undefined;
    readonly path: string;
  }[];
  readonly remove: readonly string[];
  readonly atHand: readonly string[];
}
