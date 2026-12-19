import { useState } from 'react';
import type { CatalogueExperiences } from '@offscreen/story-play/renewal/schemas';
import { EMPTY_WRITING, type WritingDraft } from './writer-settings-editor';
import type { Invention } from '@offscreen/stories/schemas';

/** The prepared experience the participant picked and the adjustments made to it (SP-13). */
export function useExperienceChoice(
  experiences: CatalogueExperiences['items'] | undefined,
) {
  const [key, setKey] = useState('');
  const [adjusted, setAdjusted] = useState<Partial<Invention>>({});
  const [writing, setWriting] = useState<WritingDraft>(EMPTY_WRITING);
  return {
    key,
    experience: experiences?.find((e) => e.key === key),
    adjusted,
    writing,
    pick: (next: string) => {
      setKey(next);
      setAdjusted({});
      setWriting(EMPTY_WRITING);
    },
    setAdjusted,
    setWriting,
  };
}
