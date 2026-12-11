'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import { CustomizePanel, type Preset } from '../components/customize-panel';
import { PreparedList } from '../components/prepared-list';
import { PremiseField } from '../components/premise-field';
import { selectionForLaunch } from '../components/launch-selection';
import {
  ReferencePicker,
  type ChosenReference,
} from '../components/reference-picker';
import {
  DeveloperOption,
  StartControl,
  StartProblems,
  StorytellerField,
  UnresolvedStart,
} from '../components/start-form-parts';
import { TemplateSelect } from '../components/template-select';
import {
  devCapabilitiesOptions,
  experiencesOptions,
  profilesOptions,
  templatesOptions,
} from '../queries';
import { useLaunch } from '../use-launch';
import { useStartQuote } from '../use-start-quote';

export function NewStoryScreen({
  ownerTag,
  requestedExecutionMode,
}: Readonly<{
  ownerTag: string;
  requestedExecutionMode: ExecutionMode;
}>) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const templates = useQuery(templatesOptions(ownerTag));
  const experiences = useQuery(experiencesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const launch = useLaunch({ ownerTag });

  const [premise, setPremise] = useState('');
  const [templateKey, setTemplateKey] = useState('');
  const [profileId, setProfileId] = useState('');
  const [preset, setPreset] = useState<Preset>('open-world');
  const [experienceKey, setExperienceKey] = useState('');
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const canInspect = capabilities.data?.inspect === true;
  const [hold, setHold] = useState(false);
  const canHold = capabilities.data?.hold === true;

  // A participant may choose a Storyteller; without a choice the server's default writes.
  const shownId = profileId || (profiles.data?.default?.profileId ?? '');
  const shownProfile = profiles.data?.items.find(
    (p) => p.profileId === shownId,
  );
  const chosen = profileId ? shownProfile : undefined;
  const experience = experiences.data?.items.find(
    (e) => e.key === experienceKey,
  );

  const selection = selectionForLaunch({
    experience,
    premise,
    profilePin: chosen && {
      profileId: chosen.profileId,
      revisionId: chosen.headRevisionId,
    },
    references,
    preset,
    template: templates.data?.items.find((t) => t.key === templateKey),
    inspect: canInspect && inspect,
    executionMode: requestedExecutionMode,
  });
  // A prepared experience always continues into its opening.
  const openingPolicy = canHold && hold && !experience ? 'hold' : 'continue';
  const quote = useStartQuote(
    ownerTag,
    selection,
    !launch.blocked && !launch.sending,
  );
  const unresolved = launch.sending ? null : launch.record;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      {unresolved ? <UnresolvedStart record={unresolved} /> : null}
      <form
        aria-labelledby="new-story-title"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          // The click consents to the quote shown with the control, and only to it.
          if (selection && quote.shown) {
            launch.start({ quote: quote.shown, selection, openingPolicy });
          }
        }}
      >
        <h2 id="new-story-title" className="sr-only">
          Begin a story
        </h2>
        <PreparedList
          experiences={experiences.data?.items ?? []}
          value={experienceKey}
          onChange={setExperienceKey}
        />
        {experience ? null : (
          <>
            <PremiseField value={premise} onChange={setPremise} />
            <TemplateSelect
              templates={templates.data?.items ?? []}
              value={templateKey}
              onSelect={(next) => {
                setTemplateKey(next?.key ?? '');
                if (next?.text !== undefined) {
                  setPremise(next.text);
                }
              }}
            />
            <StorytellerField
              profiles={profiles.data}
              failed={profiles.isError}
              value={profileId}
              onChange={setProfileId}
            />
            <CustomizePanel
              preset={preset}
              onPreset={setPreset}
              defaults={shownProfile?.creativeDefaults}
            />
            <ReferencePicker
              ownerTag={ownerTag}
              value={references}
              onChange={setReferences}
            />
          </>
        )}
        {canInspect ? (
          <DeveloperOption
            id="inspect"
            label="Inspect (developer)"
            checked={inspect}
            onChange={setInspect}
          />
        ) : null}
        {canHold && !experience ? (
          <DeveloperOption
            id="hold"
            label="Hold after initialization (developer)"
            checked={hold}
            onChange={setHold}
          />
        ) : null}
        {requestedExecutionMode === 'scripted' ? (
          <p className="text-sm text-muted-foreground">
            Scripted mode (development only): writer steps use the built-in
            scripted model, not a live provider.
          </p>
        ) : null}
        <StartProblems
          outcome={launch.outcome}
          quoteRefused={quote.refused}
          unreadable={launch.unreadable}
        />
        <StartControl
          label={experience ? 'Play' : 'Begin'}
          shown={quote.shown}
          reading={quote.reading}
          sending={launch.sending}
          blocked={launch.blocked}
        />
      </form>
    </main>
  );
}
