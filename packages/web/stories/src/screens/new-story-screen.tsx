'use client';

import {
  type ComponentProps,
  type SubmitEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { Page, PageHeader, useLeaveWarning } from '@offscreen/design-system';
import { DeveloperOptions } from '../components/developer-options';
import { OfferRefusalNotice } from '../components/offer-refusal';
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
  'Your Story Prompt is not saved to your account. Leave anyway?';

export function NewStoryScreen({
  ownerTag,
  accountTag,
}: {
  ownerTag: string;
  accountTag: string;
}) {
  const start = useStart(ownerTag, accountTag);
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
      <StartForm ownerTag={ownerTag} accountTag={accountTag} start={start} />
    </Page>
  );
}

interface StartFormProps {
  ownerTag: string;
  accountTag: string;
  start: Start;
}

function StartForm({
  ownerTag,
  accountTag,
  start: { stored, last, send },
}: StartFormProps) {
  const form = useStartDraft(ownerTag, accountTag, last);
  const { draft, change } = form;
  const [isChecked, setIsChecked] = useState(false);
  const premiseRef = useRef<HTMLTextAreaElement>(null);
  const refusalId = useId();
  const isUnsaved = draft.premise !== '' && !hasArrived(last?.outcome);
  useLeaveWarning(isUnsaved ? LEAVE_WARNING : null);

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (premiseProblem(draft.premise) !== null) {
      setIsChecked(true);
      premiseRef.current?.focus();
    } else if (form.request) {
      send(form.request);
    }
  };

  return (
    <form
      aria-label="New story"
      noValidate
      className="space-y-6"
      onSubmit={handleSubmit}
    >
      <OfferRefusalNotice
        id={refusalId}
        refusal={form.refusal}
        offer={form.offer}
        onLifted={() => premiseRef.current?.focus()}
      />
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
        offered={form.offered}
        onChange={change}
      />
      <Ending
        start={{ stored, last }}
        form={form}
        refusedBy={form.refusal && refusalId}
      />
    </form>
  );
}

/** What the last start says, and Begin with why it waits. */
function Ending({
  start: { stored, last },
  form,
  refusedBy,
}: {
  start: Pick<Start, 'stored' | 'last'>;
  form: ReturnType<typeof useStartDraft>;
  refusedBy: string | null;
}) {
  return (
    <>
      <StartProblems
        outcome={form.outcome}
        unreadable={stored === 'unreadable'}
      />
      <StartControl
        status={startUnderWay(last) === 'first' ? 'pending' : 'idle'}
        blocked={stored !== 'absent'}
        ready={form.ready}
        refusedBy={refusedBy}
        offer={form.offer}
      />
    </>
  );
}

function Pickers({
  ownerTag,
  draft,
  writerProblem,
  offered,
  onChange,
}: {
  ownerTag: string;
  draft: StartDraft;
  writerProblem: string | null;
  offered: ComponentProps<typeof DeveloperOptions>['offered'];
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
        drafts={draft.drafts}
        onChange={onChange}
      />
      <ReferencePicker
        ownerTag={ownerTag}
        value={draft.references}
        onChange={onChange}
      />
      <DeveloperOptions offered={offered} draft={draft} onChange={onChange} />
    </>
  );
}
