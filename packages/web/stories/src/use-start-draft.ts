'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ChosenReference } from './components/reference-picker';
import { devCapabilitiesOptions } from './queries';
import { lastStart, toStartRequest } from './start-request';
import type { StorytellerChoice } from './storyteller-choice';
import { useModeOffer } from './use-mode-offer';
import type { useStart } from './use-start';

export function useStartDraft(
  ownerTag: string,
  start: ReturnType<typeof useStart>,
) {
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const [premise, setPremise] = useState('');
  const [chosen, setChosen] = useState<StorytellerChoice>();
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const { mode, offer, scriptedOffered, setScripted } = useModeOffer(ownerTag);
  const canInspect = capabilities.data?.inspect === true;
  // A refusal's maximum is the newest the server reported; else the offer read before the click.
  const last = lastStart(start, mode);
  return {
    premise,
    setPremise,
    chosen,
    setChosen,
    references,
    setReferences,
    developer: {
      inspect: canInspect ? { checked: inspect, set: setInspect } : null,
      scripted: scriptedOffered
        ? { checked: mode === 'scripted', set: setScripted }
        : null,
    },
    outcome: last.outcome,
    request: toStartRequest({
      mode,
      maximum: last.maximum ?? offer.data?.maximum ?? null,
      premise,
      chosen,
      references,
      inspect: canInspect && inspect,
    }),
  };
}
