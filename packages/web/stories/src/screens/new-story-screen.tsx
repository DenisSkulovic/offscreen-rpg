'use client';

import { type SubmitEvent, useRef, useState } from 'react';
import { Page, PageHeader, useLeaveWarning } from '@offscreen/design-system';
import { DeveloperOptions } from '../components/developer-options';
import { PremiseField } from '../components/premise-field';
import { ReferencePicker } from '../components/reference-picker';
import { StartControl } from '../components/start-control';
import { StartProblems } from '../components/start-problems';
import { StoryPresetPicker } from '../components/story-preset-picker';
import { StorytellerPicker } from '../components/storyteller-picker';
import { UnresolvedStart } from '../components/unresolved-start';
import { type Start, useStart } from '../hooks/use-start';
import { useStartDraft } from '../hooks/use-start-draft';
import { premiseProblem } from '../premise';
import { hasArrived, startUnderWay } from '../start-request';
import type { StartDraft } from '../start.types';

const LEAVE_WARNING =
  'Your Story Prompt is not saved. Leaving this page drops it. Leave anyway?';

export function NewStoryScreen({ ownerTag }: { ownerTag: string }) {
  const start = useStart(ownerTag);
  const { stored, last, sendAgain } = start;
  const underWay = startUnderWay(last);
  return (
    <Page width="form">
      <PageHeader title="New story" />
      {typeof stored === 'object' && underWay !== 'first' && (
        <UnresolvedStart
          record={stored}
          status={underWay === 'again' ? 'pending' : 'idle'}
          onSendAgain={sendAgain}
        />
      )}
      <StartForm ownerTag={ownerTag} start={start} />
    </Page>
  );
}

function StartForm({
  ownerTag,
  start: { stored, last, send },
}: {
  ownerTag: string;
  start: Start;
}) {
  const form = useStartDraft(ownerTag, last);
  const { draft, change, request } = form;
  const [isChecked, setIsChecked] = useState(false);
  const premiseRef = useRef<HTMLTextAreaElement>(null);
  const isUnsaved = draft.premise !== '' && !hasArrived(last?.outcome);
  useLeaveWarning(isUnsaved ? LEAVE_WARNING : null);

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
        onChange={change}
      />
      <Pickers
        ownerTag={ownerTag}
        draft={draft}
        writerProblem={form.writerProblem}
        onChange={change}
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
        status={startUnderWay(last) === 'first' ? 'pending' : 'idle'}
        blocked={stored !== 'absent'}
        ready={form.maximum !== null}
        offer={form.offer}
      />
    </form>
  );
}

function Pickers({
  ownerTag,
  draft,
  writerProblem,
  onChange,
}: {
  ownerTag: string;
  draft: StartDraft;
  writerProblem: string | null;
  onChange: (patch: Partial<StartDraft>) => void;
}) {
  return (
    <>
      <StoryPresetPicker
        ownerTag={ownerTag}
        premise={draft.premise}
        onChange={onChange}
      />
      <StorytellerPicker
        ownerTag={ownerTag}
        problem={writerProblem}
        value={draft.chosen}
        onChange={onChange}
      />
      <ReferencePicker
        ownerTag={ownerTag}
        value={draft.references}
        onChange={onChange}
      />
    </>
  );
}
