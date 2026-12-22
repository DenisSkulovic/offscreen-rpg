'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { StartInput } from '@offscreen/story-play/schemas';
import { PremiseField, PREMISE_LIMIT } from '../components/premise-field';
import {
  ReferencePicker,
  type ChosenReference,
} from '../components/reference-picker';
import {
  DeveloperOption,
  StartControl,
  StartProblems,
  blockedText,
  UnresolvedStart,
} from '../components/start-form-parts';
import { StoryPresetPicker } from '../components/story-preset-picker';
import {
  isEdited,
  StorytellerPicker,
  type StorytellerChoice,
} from '../components/storyteller-picker';
import {
  devCapabilitiesOptions,
  profilesOptions,
  startOfferOptions,
  templatesOptions,
} from '../queries';
import { useStart } from '../use-start';

export function NewStoryScreen({
  ownerTag,
  requestedExecutionMode,
}: Readonly<{
  ownerTag: string;
  requestedExecutionMode: StartInput['mode'];
}>) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const offer = useQuery(startOfferOptions(ownerTag, requestedExecutionMode));
  const templates = useQuery(templatesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const start = useStart({ ownerTag });

  const [premise, setPremise] = useState('');
  const [chosen, setChosen] = useState<StorytellerChoice>();
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const canInspect = capabilities.data?.inspect === true;

  const prompt =
    premise.trim().length > 0 && premise.length <= PREMISE_LIMIT
      ? premise
      : null;
  // A refusal's maximum is the newest the server reported; else the offer read before the click.
  const refusedMaximum =
    typeof start.outcome === 'object' && start.outcome !== null
      ? start.outcome.maximum
      : undefined;
  const maximum = refusedMaximum ?? offer.data?.maximum ?? null;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      <UnresolvedStart start={start} />
      <form
        aria-labelledby="new-story-title"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (prompt !== null && maximum !== null) {
            start.start({
              mode: requestedExecutionMode,
              maximum,
              prompt,
              ...(chosen
                ? {
                    profile: {
                      id: chosen.profile.profileId,
                      revision: chosen.profile.headRevision,
                    },
                    ...(isEdited(chosen)
                      ? { storytellerPrompt: chosen.prompt }
                      : {}),
                  }
                : {}),
              ...(references.length > 0
                ? { references: references.map((r) => r.collectionId) }
                : {}),
              ...(canInspect && inspect ? { inspect: true as const } : {}),
            });
          }
        }}
      >
        <h2 id="new-story-title" className="sr-only">
          Begin a story
        </h2>
        <PremiseField value={premise} onChange={setPremise} />
        <StoryPresetPicker
          presets={templates.data?.items}
          failed={templates.isError}
          premise={premise}
          onFill={setPremise}
        />
        <StorytellerPicker
          profiles={profiles.data}
          failed={profiles.isError}
          value={chosen}
          onChange={setChosen}
        />
        <ReferencePicker
          ownerTag={ownerTag}
          value={references}
          onChange={setReferences}
        />
        {canInspect ? (
          <DeveloperOption
            id="inspect"
            label="Inspect (developer)"
            checked={inspect}
            onChange={setInspect}
          />
        ) : null}
        {requestedExecutionMode === 'scripted' ? (
          <p className="text-sm text-muted-foreground">
            Scripted mode (development only): writer steps use the built-in
            scripted model, not a live provider.
          </p>
        ) : null}
        {offer.data?.blocked ? <p>{blockedText(offer.data.blocked)}</p> : null}
        <StartProblems outcome={start.outcome} unreadable={start.unreadable} />
        <StartControl
          label="Begin"
          sending={start.sending}
          blocked={start.blocked}
          disabled={prompt === null || maximum === null}
        />
      </form>
    </main>
  );
}
