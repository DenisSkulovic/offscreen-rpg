'use client';

import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Checkbox, Label } from '@offscreen/design-system';
import type {
  ExecutionMode,
  LaunchSelection,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import {
  CustomizePanel,
  settingsFor,
  type Preset,
} from '../components/customize-panel';
import { TEXT_LINK } from '../components/link-styles';
import { PreparedList } from '../components/prepared-list';
import { PREMISE_LIMIT, PremiseField } from '../components/premise-field';
import { ProfileSelect } from '../components/profile-select';
import { QuotePanel } from '../components/quote-panel';
import {
  ReferencePicker,
  type ChosenReference,
} from '../components/reference-picker';
import { TemplateSelect } from '../components/template-select';
import {
  devCapabilitiesOptions,
  experiencesOptions,
  profilesOptions,
  requestLaunchQuote,
  templatesOptions,
} from '../queries';
import { useLaunch } from '../use-launch';

const REFUSALS: Record<string, string> = {
  insufficient_allowance: 'Your sponsored allowance is not enough for this.',
  selection_stale: 'One of your choices has changed. Reload the choices.',
  quote_expired: 'The cost expired. Ask for it again.',
  default_profile_unavailable:
    'The default storyteller is unavailable; choose one to continue',
  premise_too_long: 'Your premise is too long.',
};
const refusalText = (code: string) =>
  REFUSALS[code] ?? 'This could not be started. Nothing was sent twice.';

type StarterPin = { key: string; version: number; digest: string };
type StorytellerPin = { profileId: string; revisionId: string };

function exactPin(source: StarterPin): StarterPin {
  return { key: source.key, version: source.version, digest: source.digest };
}

/**
 * Prepared experience wins. A custom premise must be nonempty after trimming and
 * no longer than the field limit; the selection keeps the original text.
 */
function selectionForLaunch(input: {
  experience: StarterPin | undefined;
  premise: string;
  profilePin: StorytellerPin | undefined;
  references: readonly ChosenReference[];
  preset: Preset;
  template: StarterPin | undefined;
  inspect: boolean;
  executionMode: ExecutionMode;
}): LaunchSelection | null {
  const mode = { executionMode: input.executionMode };
  const optIn = input.inspect ? { inspect: true as const } : {};
  if (input.experience) {
    return {
      kind: 'prepared',
      experiencePin: exactPin(input.experience),
      ...mode,
      ...optIn,
    };
  }
  if (input.premise.trim().length === 0) {
    return null;
  }
  if (input.premise.length > PREMISE_LIMIT) {
    return null;
  }
  if (!input.profilePin) {
    return null;
  }
  return {
    kind: 'custom',
    premise: input.premise,
    profilePin: input.profilePin,
    references: input.references.map(({ collectionId, edition }) => ({
      collectionId,
      edition,
    })),
    creativeSettings: settingsFor(input.preset),
    ...(input.template ? { templatePin: exactPin(input.template) } : {}),
    ...mode,
    ...optIn,
  };
}

export function NewStoryScreen({
  userId,
  ownerTag,
  requestedExecutionMode,
}: Readonly<{
  userId: string;
  ownerTag: string;
  requestedExecutionMode: ExecutionMode;
}>) {
  const profiles = useQuery(profilesOptions(ownerTag));
  const templates = useQuery(templatesOptions(ownerTag));
  const experiences = useQuery(experiencesOptions(ownerTag));
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const launch = useLaunch({ userId, ownerTag });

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

  const chosenId = profileId || (profiles.data?.default?.profileId ?? '');
  const chosen = profiles.data?.items.find((p) => p.profileId === chosenId);
  // The displayed default pin is sent even when untouched.
  const profilePin = profileId
    ? chosen && { profileId, revisionId: chosen.headRevisionId }
    : (profiles.data?.default ?? undefined);
  const template = templates.data?.items.find((t) => t.key === templateKey);
  const experience = experiences.data?.items.find(
    (e) => e.key === experienceKey,
  );

  const selection = selectionForLaunch({
    experience,
    premise,
    profilePin: profilePin || undefined,
    references,
    preset,
    template,
    inspect: canInspect && inspect,
    executionMode: requestedExecutionMode,
  });
  // A prepared experience always continues into its opening.
  const openingPolicy: 'continue' | 'hold' =
    canHold && hold && !experience ? 'hold' : 'continue';
  const key = JSON.stringify([selection, openingPolicy]);

  // The quote belongs to the exact selection it was asked for: any edit hides it, and a
  // late answer for an earlier selection is never shown.
  const quote = useMutation({
    networkMode: 'always',
    // The quote request has no opening policy; it only binds the consent to it.
    mutationFn: (asked: {
      selection: LaunchSelection;
      openingPolicy: 'continue' | 'hold';
    }) => requestLaunchQuote(ownerTag, asked.selection),
  });
  const quotedKey =
    quote.variables &&
    JSON.stringify([quote.variables.selection, quote.variables.openingPolicy]);
  const current = quote.data && quotedKey === key ? quote.data : null;

  const unresolved = launch.sending ? null : launch.pointer;
  const refused =
    typeof launch.outcome === 'object' ? launch.outcome?.refused : undefined;
  const quoteError = quote.error && quotedKey === key ? quote.error : null;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">New story</h1>
      {unresolved ? (
        <div role="alert" className="space-y-1">
          <p>
            We do not know yet whether your last story started. Check it before
            beginning another.
          </p>
          <Link
            className={TEXT_LINK}
            href={`/stories/launches/${unresolved.operationId}`}
          >
            Check status
          </Link>
        </div>
      ) : null}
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
          {profiles.data ? (
            <ProfileSelect
              profiles={profiles.data}
              value={chosenId}
              onChange={setProfileId}
            />
          ) : null}
          {!profiles.data && profiles.isError ? (
            <p role="alert">Storytellers are unavailable.</p>
          ) : null}
          {!profiles.data && !profiles.isError ? (
            <p>Loading storytellers</p>
          ) : null}
          <CustomizePanel
            preset={preset}
            onPreset={setPreset}
            defaults={chosen?.creativeDefaults}
          />
          <ReferencePicker
            ownerTag={ownerTag}
            value={references}
            onChange={setReferences}
          />
        </>
      )}
      {canInspect ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="inspect"
            checked={inspect}
            onCheckedChange={(checked) => setInspect(checked === true)}
          />
          <Label htmlFor="inspect">Inspect (developer)</Label>
        </div>
      ) : null}
      {canHold && !experience ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="hold"
            checked={hold}
            onCheckedChange={(checked) => setHold(checked === true)}
          />
          <Label htmlFor="hold">Hold after initialization (developer)</Label>
        </div>
      ) : null}
      {requestedExecutionMode === 'scripted' ? (
        <p className="text-sm text-muted-foreground">
          Scripted mode (development only): writer steps use the built-in
          scripted model, not a live provider.
        </p>
      ) : null}
      {current ? <QuotePanel quote={current} /> : null}
      {quoteError ? (
        <p role="alert">
          {refusalText(quoteError instanceof ApiError ? quoteError.code : '')}
        </p>
      ) : null}
      {refused ? <p role="alert">{refusalText(refused)}</p> : null}
      {launch.outcome === 'storage_unavailable' ? (
        <p role="alert">
          This browser cannot keep a record of the launch, so nothing was sent.
          Allow site storage and try again.
        </p>
      ) : null}
      {launch.unreadable ? (
        <p role="alert">
          This tab cannot read its record of an earlier launch, so nothing can
          be sent from it. Allow site storage, or close this tab and open the
          page in a new one.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={!selection || quote.isPending || launch.sending}
          onClick={() =>
            selection && quote.mutate({ selection, openingPolicy })
          }
        >
          Show the cost
        </Button>
        <Button
          type="button"
          disabled={!current || launch.sending || launch.blocked}
          onClick={() => {
            if (!current) {
              return;
            }
            // One quote carries one consent.
            quote.reset();
            launch.begin(current, openingPolicy);
          }}
        >
          Begin
        </Button>
      </div>
    </main>
  );
}
