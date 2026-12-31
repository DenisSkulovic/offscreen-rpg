'use client';

import { FirstRead, Loading, Skeleton } from '@offscreen/design-system';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { preparedSetup } from '../attempts';
import { useAttemptPick } from '../hooks/use-attempt-pick';
import {
  type InspectionEvidence,
  useInspectionEvidence,
} from '../hooks/use-inspection-evidence';
import { PANEL_TITLES } from '../panels';
import { FilesPanel } from './files-panel';
import { StepsPanel } from './steps-panel';

interface InspectionSessionProps {
  storyId: string;
  ownerTag: string;
  documentsElement: HTMLElement | null;
  agentElement: HTMLElement | null;
  onConcealed: () => void;
}

/** Both panels over one read of the evidence, put into the elements the layout gave. */
export function InspectionSession({
  storyId,
  ownerTag,
  documentsElement,
  agentElement,
  onConcealed,
}: InspectionSessionProps) {
  const { attempt, pickAttempt } = useAttemptPick();
  const { concealed, steps, attempts, chosen, changes, preview } =
    useInspectionEvidence({
      storyId,
      ownerTag,
      attempt,
      withChanges: documentsElement !== null,
      onConcealed,
    });
  if (concealed) {
    return null;
  }
  return (
    <>
      {documentsElement &&
        createPortal(
          <PanelContent
            title={PANEL_TITLES.documents}
            steps={steps}
            loading="Loading the files"
            failure="Files could not be read."
          >
            <FilesPanel chosen={chosen} changes={changes} />
          </PanelContent>,
          documentsElement,
        )}
      {agentElement &&
        createPortal(
          <PanelContent
            title={PANEL_TITLES.agent}
            steps={steps}
            loading="Loading the steps"
            failure="Steps could not be read."
          >
            <StepsPanel
              prepared={preparedSetup(steps.data ?? [])}
              attempts={attempts}
              chosen={chosen}
              following={attempt === undefined}
              onPick={pickAttempt}
              preview={preview}
            />
          </PanelContent>,
          agentElement,
        )}
    </>
  );
}

interface PanelContentProps {
  title: string;
  steps: InspectionEvidence['steps'];
  loading: string;
  failure: string;
  /** Shown once the steps are read. A failure hides them on purpose (SWB-39). */
  children: ReactNode;
}

function PanelContent({
  title,
  steps,
  loading,
  failure,
  children,
}: PanelContentProps) {
  return (
    <>
      <h2 className="font-semibold">{title}</h2>
      {steps.isSuccess ? (
        children
      ) : (
        <FirstRead
          failed={steps.isError}
          title={failure}
          onRetry={steps.refetch}
          retrying={steps.isFetching}
        >
          <Loading label={loading}>
            <Skeleton className="h-48 w-full" />
          </Loading>
        </FirstRead>
      )}
    </>
  );
}
