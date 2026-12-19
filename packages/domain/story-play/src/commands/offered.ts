import type { PreparedNarrativeStart } from '@offscreen/content-packages';
import { INVENTION_DOMAINS } from '@offscreen/stories/schemas';
import type { Customization } from '../schemas/shapes.js';

/**
 * SP-13: a customization is offered when it changes only what the experience exposes. Writer
 * settings need `writer-settings`; an invention level that differs from the experience's
 * recommendation needs `invention.<domain>`; another preset needs some invention adjustment.
 * Stories still judges the values against the ceiling and locks.
 */
export function customizationOffered(
  experience: Pick<
    PreparedNarrativeStart,
    'adjustments' | 'recommendedInvention' | 'inventionPreset'
  >,
  customization: Customization,
): boolean {
  const exposed = new Set(experience.adjustments);
  if (
    Object.keys(customization.overrides).length > 0 &&
    !exposed.has('writer-settings')
  ) {
    return false;
  }
  const changed = INVENTION_DOMAINS.filter(
    (domain) =>
      customization.invention[domain] !==
      experience.recommendedInvention[domain],
  );
  if (!changed.every((domain) => exposed.has(`invention.${domain}`))) {
    return false;
  }
  return (
    customization.inventionPreset === experience.inventionPreset ||
    INVENTION_DOMAINS.some((domain) => exposed.has(`invention.${domain}`))
  );
}
