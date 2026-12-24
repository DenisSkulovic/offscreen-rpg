'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PremiseField } from '../components/premise-field';
import {
  ReferencePicker,
  type ChosenReference,
} from '../components/reference-picker';
import { DeveloperOptions } from '../components/developer-options';
import { StartControl } from '../components/start-control';
import { StartProblems } from '../components/start-problems';
import { UnresolvedStart } from '../components/unresolved-start';
import { StoryPresetPicker } from '../components/story-preset-picker';
import { StorytellerPicker } from '../components/storyteller-picker';
import {
  devCapabilitiesOptions,
  profilesOptions,
  templatesOptions,
} from '../queries';
import { lastStart, toStartRequest } from '../start-request';
import type { StorytellerChoice } from '../storyteller-choice';
import { useModeOffer } from '../use-mode-offer';
import { useStart } from '../use-start';

export function NewStoryScreen({ ownerTag }: Readonly<{ ownerTag: string }>) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const templates = useQuery(templatesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const start = useStart({ ownerTag });

  const [premise, setPremise] = useState('');
  const [chosen, setChosen] = useState<StorytellerChoice>();
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const { mode, offer, scriptedOffered, setScripted } = useModeOffer(ownerTag);
  const scripted = mode === 'scripted';
  const canInspect = capabilities.data?.inspect === true;
  // A refusal's maximum is the newest the server reported; else the offer read before the click.
  const last = lastStart(start, mode);
  const maximum = last.maximum ?? offer.data?.maximum ?? null;
  const request = toStartRequest({
    mode,
    maximum,
    premise,
    chosen,
    references,
    inspect: canInspect && inspect,
  });

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      <UnresolvedStart start={start} />
      <form
        aria-labelledby="new-story-title"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (request) {
            start.start(request);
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
        <DeveloperOptions
          inspect={canInspect ? { checked: inspect, set: setInspect } : null}
          scripted={
            scriptedOffered ? { checked: scripted, set: setScripted } : null
          }
        />
        <StartProblems outcome={last.outcome} unreadable={start.unreadable} />
        <StartControl
          label="Begin"
          sending={start.sending}
          blocked={start.blocked}
          disabled={!request}
        />
      </form>
    </main>
  );
}
