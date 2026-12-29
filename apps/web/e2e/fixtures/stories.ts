// Arrange: stories, made through the public API as the person who owns them. The scripted model writes
// each passage at once, so a story takes about half a second instead of the form's round trip.
import { randomUUID } from 'node:crypto';
import type { APIResponse } from '@playwright/test';
import { expect } from '@playwright/test';
import { z } from 'zod';
import type { Person } from './people';

/** What a story is about when a case does not care. */
export const PREMISE = 'A lighthouse keeper hears a second bell.';

/** A Story Prompt whose named step fails the first time it is written (`support/scripted-writer.ts`). */
export const failingPrompt = (step: 'setup' | 'opening' | 'continuation') =>
  `${PREMISE} [fail once: ${step} ${randomUUID()}]`;

/** Close together: the scripted model answers within a fraction of a second. */
const READS = { intervals: [50], timeout: 10_000 };

const offerSchema = z.object({ maximum: z.string() });
const startSchema = z.object({
  state: z.string(),
  storyId: z.string().optional(),
});
const passageSchema = z.object({
  number: z.number(),
  title: z.string(),
  text: z.string(),
});
const viewSchema = z.object({
  passage: passageSchema.nullable(),
  next: z.object({ maximum: z.string() }).nullable(),
  setup: z
    .object({
      commands: z.object({
        beginStory: z
          .object({
            setup: z.number(),
            revision: z.number(),
            maximum: z.string(),
          })
          .optional(),
      }),
    })
    .optional(),
});

type Passage = z.infer<typeof passageSchema>;

export interface ArrangedStory {
  readonly storyId: string;
  /** Names the story's start, whose page a person waits on. */
  readonly startKey: string;
  /** The published passages as the API gave them, oldest first. */
  readonly passages: readonly Passage[];
}

export interface StoryOptions {
  readonly prompt?: string;
  /** How many passages are published; the first option is chosen between them. */
  readonly passages?: number;
}

async function answered<T>(
  schema: z.ZodType<T>,
  response: APIResponse,
): Promise<T> {
  expect(response.status(), await response.text()).toBeLessThan(300);
  return schema.parse(await response.json());
}

/** A story the person can read and continue. */
export async function arrangeStory(
  { api }: Person,
  { prompt = PREMISE, passages = 1 }: StoryOptions = {},
): Promise<ArrangedStory> {
  const { storyId, startKey } = await start(api, prompt);
  await begin(api, storyId);
  const published = [await readPassage(api, storyId, 1)];
  while (published.length < passages) {
    published.push(await choose(api, storyId, published.length));
  }
  return { storyId, startKey, passages: published };
}

/** A story that is set up and waits for its first passage. */
export async function arrangeSetUpStory({ api }: Person): Promise<string> {
  const { storyId } = await start(api, PREMISE);
  return storyId;
}

/** Chooses the first option of the current passage, elsewhere than on the page under test. */
export async function choose(
  api: Person['api'],
  storyId: string,
  current: number,
): Promise<Passage> {
  const { next } = await readView(api, storyId);
  const maximum = next?.maximum;
  expect(maximum, 'the story offers no next step').toBeDefined();
  const chosen = await api.post(
    `/api/stories/${storyId}/passages/${String(current)}/choice`,
    { option: 0, maximum },
  );
  expect(chosen.status(), await chosen.text()).toBeLessThan(300);
  return readPassage(api, storyId, current + 1);
}

async function start(
  api: Person['api'],
  prompt: string,
): Promise<{ storyId: string; startKey: string }> {
  const { maximum } = await answered(
    offerSchema,
    await api.get('/api/stories/start-offer?mode=scripted'),
  );
  const clientKey = randomUUID();
  const started = await api.post('/api/stories', {
    clientKey,
    mode: 'scripted',
    maximum,
    prompt,
  });
  expect(started.status(), await started.text()).toBeLessThan(300);
  let storyId = '';
  await expect
    .poll(async () => {
      const read = await answered(
        startSchema,
        await api.get(`/api/stories/starts/${clientKey}`),
      );
      storyId = read.storyId ?? '';
      return read.state;
    }, READS)
    .toBe('set_up');
  return { storyId, startKey: clientKey };
}

/** Asks for the first passage of a story that is set up. */
async function begin(api: Person['api'], storyId: string): Promise<void> {
  const { setup } = await readView(api, storyId);
  const offered = setup?.commands.beginStory;
  expect(offered, 'the story offers no first passage').toBeDefined();
  const begun = await api.post(
    `/api/stories/${storyId}/setups/${String(offered?.setup)}/first-passage`,
    { revision: offered?.revision, maximum: offered?.maximum },
  );
  expect(begun.status(), await begun.text()).toBeLessThan(300);
}

const readView = async (api: Person['api'], storyId: string) =>
  answered(viewSchema, await api.get(`/api/stories/${storyId}`));

/** Waits until the passage is the current one. */
async function readPassage(
  api: Person['api'],
  storyId: string,
  number: number,
): Promise<Passage> {
  let passage: Passage | null = null;
  await expect
    .poll(async () => {
      ({ passage } = await readView(api, storyId));
      return passage?.number;
    }, READS)
    .toBe(number);
  return passageSchema.parse(passage);
}
