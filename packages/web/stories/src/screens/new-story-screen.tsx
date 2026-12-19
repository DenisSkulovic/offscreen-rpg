'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { StartInput } from '@offscreen/story-play/renewal/schemas';
import { PreparedList } from '../components/prepared-list';
import { PremiseField } from '../components/premise-field';
import {
  ReferencePicker,
  type ChosenReference,
} from '../components/reference-picker';
import { startSource } from '../components/start-source';
import {
  DeveloperOption,
  StartControl,
  StartProblems,
  UnresolvedStart,
} from '../components/start-form-parts';
import { TemplateSelect } from '../components/template-select';
import {
  devCapabilitiesOptions,
  experiencesOptions,
  templatesOptions,
} from '../queries';
import { useStart } from '../use-start';

/** The maximum is shown only once the server has reported it; the first start probes for it. */
const UNREPORTED_MAXIMUM = '0';

export function NewStoryScreen({
  ownerTag,
  requestedExecutionMode,
}: Readonly<{
  ownerTag: string;
  requestedExecutionMode: StartInput['mode'];
}>) {
  const templates = useQuery(templatesOptions(ownerTag));
  const experiences = useQuery(experiencesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const start = useStart({ ownerTag });

  const [premise, setPremise] = useState('');
  const [templateKey, setTemplateKey] = useState('');
  const [experienceKey, setExperienceKey] = useState('');
  const [references, setReferences] = useState<ChosenReference[]>([]);
  const [inspect, setInspect] = useState(false);
  const canInspect = capabilities.data?.inspect === true;

  const experience = experiences.data?.items.find(
    (e) => e.key === experienceKey,
  );
  const source = startSource({ experience, premise, references });
  // The maximum beside the control is the one the server reported with its last refusal.
  const reported =
    typeof start.outcome === 'object' && start.outcome !== null
      ? (start.outcome.maximum ?? null)
      : null;
  const unresolved = start.sending ? null : start.record;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      {unresolved ? <UnresolvedStart record={unresolved} /> : null}
      <form
        aria-labelledby="new-story-title"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (source) {
            start.start({
              mode: requestedExecutionMode,
              maximum: reported ?? UNREPORTED_MAXIMUM,
              source,
              ...(canInspect && inspect ? { inspect: true as const } : {}),
            });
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
        {requestedExecutionMode === 'scripted' ? (
          <p className="text-sm text-muted-foreground">
            Scripted mode (development only): writer steps use the built-in
            scripted model, not a live provider.
          </p>
        ) : null}
        <StartProblems outcome={start.outcome} unreadable={start.unreadable} />
        <StartControl
          label={experience ? 'Play' : 'Begin'}
          maximum={reported}
          scripted={requestedExecutionMode === 'scripted'}
          sending={start.sending}
          blocked={start.blocked}
          disabled={source === null}
        />
      </form>
    </main>
  );
}
