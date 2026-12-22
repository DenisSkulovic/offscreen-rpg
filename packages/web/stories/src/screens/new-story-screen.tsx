'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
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

/** The start offer of the mode the developer's checkbox chooses: live unless ticked (STW-48). */
function useModeOffer(ownerTag: string) {
  const [scripted, setScripted] = useState(false);
  const liveOffer = useQuery(startOfferOptions(ownerTag, 'live'));
  // Answered only where the scripted mode is offered, which a release never does.
  const scriptedOffer = useQuery(startOfferOptions(ownerTag, 'scripted'));
  return {
    mode: scripted ? ('scripted' as const) : ('live' as const),
    offer: scripted ? scriptedOffer : liveOffer,
    scriptedOffered: scriptedOffer.data !== undefined,
    scripted,
    setScripted,
  };
}

/** The last start's outcome; a refusal speaks only for the mode it was sent in (STW-48). */
function outcomeFor(
  start: ReturnType<typeof useStart>,
  mode: 'live' | 'scripted',
) {
  const refused = typeof start.outcome === 'object' && start.outcome !== null;
  return refused && start.sentMode !== mode ? null : start.outcome;
}

export function NewStoryScreen({ ownerTag }: Readonly<{ ownerTag: string }>) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const templates = useQuery(templatesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const start = useStart({ ownerTag });

  const [premise, setPremise] = useState('');
  const [chosen, setChosen] = useState<StorytellerChoice>();
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const { mode, offer, scriptedOffered, scripted, setScripted } =
    useModeOffer(ownerTag);
  const canInspect = capabilities.data?.inspect === true;

  const prompt =
    premise.trim().length > 0 && premise.length <= PREMISE_LIMIT
      ? premise
      : null;
  // A refusal's maximum is the newest the server reported; else the offer read before the click.
  const outcome = outcomeFor(start, mode);
  const refusedMaximum =
    typeof outcome === 'object' && outcome !== null
      ? outcome.maximum
      : undefined;
  const maximum = refusedMaximum ?? offer.data?.maximum ?? null;
  // A start sent again keeps its recorded mode, so the box follows it (STW-48).
  const sendAgain = () => {
    setScripted(start.record?.mode === 'scripted');
    start.sendAgain();
  };

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      <UnresolvedStart start={{ ...start, sendAgain }} />
      <form
        aria-labelledby="new-story-title"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (prompt !== null && maximum !== null) {
            start.start({
              mode,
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
        {scriptedOffered ? (
          <DeveloperOption
            id="scripted"
            label="Scripted run (developer)"
            checked={scripted}
            onChange={setScripted}
          />
        ) : null}
        {scripted ? (
          <p className="text-sm text-muted-foreground">
            Scripted mode (development only): writer steps use the built-in
            scripted model, not a live provider.
          </p>
        ) : null}
        {offer.data?.blocked ? <p>{blockedText(offer.data.blocked)}</p> : null}
        <StartProblems outcome={outcome} unreadable={start.unreadable} />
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
