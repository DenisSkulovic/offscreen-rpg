import { useState } from 'react';
import type { CatalogueExperiences } from '@offscreen/story-play/schemas';
import type { Invention } from '@offscreen/stories/schemas';

/** The prepared experience the participant picked and the adjustments made to it (SP-13). */
export function useExperienceChoice(
  experiences: CatalogueExperiences['items'] | undefined,
) {
  const [key, setKey] = useState('');
  const [adjusted, setAdjusted] = useState<Partial<Invention>>({});
  const [tone, setTone] = useState('');
  return {
    key,
    experience: experiences?.find((e) => e.key === key),
    adjusted,
    tone,
    pick: (next: string) => {
      setKey(next);
      setAdjusted({});
      setTone('');
    },
    setAdjusted,
    setTone,
  };
}
