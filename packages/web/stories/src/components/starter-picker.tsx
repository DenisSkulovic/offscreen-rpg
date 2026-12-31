'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useRef } from 'react';
import { Button, FirstRead } from '@offscreen/design-system';
import type { Starters } from '@offscreen/story-play/schemas';
import { profilesOptions } from '../queries';
import { startersOptions } from '../starter-queries';
import type { StartDraft } from '../start.types';
import {
  isEdited,
  readDraft,
  type StorytellerProfile,
} from '../storyteller-choice';
import { PickerChoices, type PickerItem } from './picker-choices';
import { PickerWindow } from './picker-window';
import { StarterSetupText } from './starter-setup';

type Starter = Starters['items'][number];
type Held = Pick<StartDraft, 'premise' | 'chosen' | 'drafts' | 'starter'>;

interface StarterPickerProps {
  ownerTag: string;
  draft: Held;
  onChange: (patch: Partial<StartDraft>) => void;
}

/** Starters, the window that chooses one, and the setup the form holds of it (STW-42, STW-149). */
export function StarterPicker({
  ownerTag,
  draft,
  onChange,
}: StarterPickerProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="space-y-2">
      <PickerWindow
        trigger="Pick a starter"
        triggerRef={triggerRef}
        title="Starters"
      >
        <StarterChoices ownerTag={ownerTag} draft={draft} onChange={onChange} />
      </PickerWindow>
      {draft.starter && (
        <div className="flex flex-wrap items-center gap-2">
          <p>
            Prepared setup: <bdi>{draft.starter.title}</bdi>
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onChange({ starter: undefined });
              triggerRef.current?.focus();
            }}
          >
            Remove the setup
          </Button>
        </div>
      )}
    </div>
  );
}

const WORDING = {
  loading: 'Loading the starters',
  failed: 'The starters could not be loaded. You can write your own.',
  stale: 'The starters could not be refreshed. These may be out of date.',
  empty: 'There are no starters yet.',
};

function StarterChoices({ ownerTag, draft, onChange }: StarterPickerProps) {
  const starters = useQuery(startersOptions(ownerTag));
  const profiles = useQuery(profilesOptions(ownerTag));
  const listed = starters.data?.items ?? [];
  const writer = ({ storyteller }: Starter) =>
    profiles.data?.items.find(({ builtinKey }) => builtinKey === storyteller);
  const isOwnText =
    draft.premise.trim() !== '' &&
    !listed.some(({ prompt }) => prompt === draft.premise);
  return (
    <PickerChoices
      label="Starters"
      read={starters}
      wording={WORDING}
      items={listed.map((starter) =>
        toPickerItem(starter, {
          ownerTag,
          draft,
          isOwnText,
          profile: writer(starter),
          profiles,
        }),
      )}
      initialId={
        draft.starter?.key ??
        listed.find(({ prompt }) => prompt === draft.premise)?.key
      }
      onSelect={(key) => {
        const starter = listed.find((item) => item.key === key);
        if (!starter) {
          return;
        }
        const profile = starter.storyteller ? writer(starter) : undefined;
        onChange({
          premise: starter.prompt,
          starter: starter.hasSetup ? { key, title: starter.title } : undefined,
          ...(profile && {
            chosen: readDraft(draft.drafts, draft.chosen, profile),
          }),
        });
      }}
    />
  );
}

interface Seen {
  ownerTag: string;
  draft: Held;
  isOwnText: boolean;
  /** The Storyteller the starter names, where it can be chosen. */
  profile: StorytellerProfile | undefined;
  profiles: Pick<UseQueryResult, 'data' | 'isError' | 'isFetching' | 'refetch'>;
}

function toPickerItem(starter: Starter, seen: Seen): PickerItem {
  const { key, title, summary, prompt, hasSetup } = starter;
  return {
    id: key,
    name: title,
    mark: hasSetup ? 'Prepared setup' : undefined,
    detail: (
      <>
        <p dir="auto" className="text-muted-foreground">
          {summary}
        </p>
        <p dir="auto" className="whitespace-pre-wrap">
          {prompt}
        </p>
        <WriterCheck key={`writer-${key}`} starter={starter} seen={seen} />
        {hasSetup && (
          <StarterSetupText key={key} ownerTag={seen.ownerTag} starter={key} />
        )}
      </>
    ),
    ...judge(starter, seen),
  };
}

/** Where the Storytellers could not be read, whether the named one can be chosen is not known. */
function WriterCheck({
  starter,
  seen: { profiles },
}: {
  starter: Starter;
  seen: Seen;
}) {
  if (starter.storyteller === undefined || profiles.data !== undefined) {
    return null;
  }
  return (
    <FirstRead
      failed={profiles.isError}
      title="Its Storyteller could not be checked."
      onRetry={profiles.refetch}
      retrying={profiles.isFetching}
    >
      {null}
    </FirstRead>
  );
}

/** Whether Select takes the starter, which needs its Storyteller and a change, and what it says. */
function judge(
  starter: Starter,
  seen: Seen,
): Pick<PickerItem, 'selectable' | 'note'> {
  const { storyteller } = starter;
  if (storyteller !== undefined && !seen.profile) {
    return {
      selectable: false,
      note:
        seen.profiles.data === undefined
          ? undefined
          : 'Its Storyteller cannot be chosen now.',
    };
  }
  return {
    selectable: wouldChange(starter, seen),
    note: describeReplaced(seen),
  };
}

function wouldChange(
  { key, prompt, hasSetup }: Starter,
  { draft, profile }: Seen,
): boolean {
  const writesAnother =
    profile !== undefined &&
    draft.chosen?.profile.profileId !== profile.profileId;
  return (
    prompt !== draft.premise ||
    draft.starter?.key !== (hasSetup ? key : undefined) ||
    writesAnother
  );
}

/** What of the person's own Select replaces (STW-59). */
function describeReplaced({
  draft: { chosen },
  isOwnText,
  profile,
}: Seen): string | undefined {
  const notes = isOwnText ? ['Select replaces what you have written.'] : [];
  if (
    profile &&
    chosen &&
    isEdited(chosen) &&
    chosen.profile.profileId !== profile.profileId
  ) {
    notes.push(
      `Select replaces your edited prompt for ${chosen.profile.name}.`,
    );
  }
  return notes.join(' ') || undefined;
}
