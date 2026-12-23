import type { StoryPlay } from '@offscreen/story-play';

export const DEV_INSPECTION = Symbol('DEV_INSPECTION');

/** The development inspection and the developers it admits (SP-140). */
export type DevInspection = Readonly<{
  inspection: NonNullable<StoryPlay['inspection']>;
  inspectors: readonly string[];
}>;
