import type { Inspection } from '@offscreen/story-play/renewal/inspection';

export const DEV_INSPECTION = Symbol('DEV_INSPECTION');

/** The development inspection and the developers it admits (SP-140). */
export type DevInspection = Readonly<{
  inspection: Inspection;
  inspectors: readonly string[];
}>;
