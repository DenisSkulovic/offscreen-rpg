'use client';

import { useQuery } from '@tanstack/react-query';
import { type SubmitEvent, useRef, useState } from 'react';
import { Page, PageHeader } from '@offscreen/design-system';
import { DeveloperOptions } from '../components/developer-options';
import { PremiseField } from '../components/premise-field';
import { ReferencePicker } from '../components/reference-picker';
import { StartControl } from '../components/start-control';
import { StartProblems } from '../components/start-problems';
import { StoryPresetPicker } from '../components/story-preset-picker';
import { StorytellerPicker } from '../components/storyteller-picker';
import { UnresolvedStart } from '../components/unresolved-start';
import { useLeaveWarning } from '../hooks/use-leave-warning';
import { useStart } from '../hooks/use-start';
import { useStartDraft } from '../hooks/use-start-draft';
import { premiseProblem } from '../premise';
import { presetsOptions, profilesOptions } from '../queries';

export function NewStoryScreen({ ownerTag }: { ownerTag: string }) {
  const presets = useQuery(presetsOptions(ownerTag));
  const profiles = useQuery(profilesOptions(ownerTag));
  const { stored, last, send, sendAgain } = useStart(ownerTag);
  const form = useStartDraft(ownerTag, last);
  const { draft, change, request } = form;
  const [isChecked, setIsChecked] = useState(false);
  const premiseRef = useRef<HTMLTextAreaElement>(null);
  const hasArrived =
    typeof last?.outcome === 'object' && 'arrived' in last.outcome;
  useLeaveWarning(draft.premise !== '' && !hasArrived);

  // A start that arrived stays pending until its page opens.
  const status = last?.outcome === 'sending' || hasArrived ? 'pending' : 'idle';
  const isResending = status === 'pending' && last?.resent === true;

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (premiseProblem(draft.premise) !== null) {
      setIsChecked(true);
      premiseRef.current?.focus();
    } else if (request) {
      send(request);
    }
  };

  return (
    <Page width="form">
      <PageHeader title="New story" />
      {typeof stored === 'object' && (status === 'idle' || isResending) && (
        <UnresolvedStart
          record={stored}
          status={status}
          onSendAgain={sendAgain}
        />
      )}
      <form
        aria-label="New story"
        noValidate
        className="space-y-6"
        onSubmit={handleSubmit}
      >
        <PremiseField
          ref={premiseRef}
          value={draft.premise}
          checked={isChecked}
          onChange={(premise) => {
            change({ premise });
          }}
        />
        <StoryPresetPicker
          presets={presets}
          premise={draft.premise}
          onFill={(premise) => {
            change({ premise });
          }}
        />
        <StorytellerPicker
          profiles={profiles}
          value={draft.chosen}
          onChange={(chosen) => {
            change({ chosen });
          }}
        />
        <ReferencePicker
          ownerTag={ownerTag}
          value={draft.references}
          onChange={(references) => {
            change({ references });
          }}
        />
        <DeveloperOptions
          offered={form.offered}
          draft={draft}
          onChange={change}
        />
        <StartProblems
          outcome={form.outcome}
          unreadable={stored === 'unreadable'}
        />
        <StartControl
          status={isResending ? 'idle' : status}
          blocked={stored !== 'absent'}
          ready={form.maximum !== null}
          offer={form.offer}
        />
      </form>
    </Page>
  );
}
