'use client';

import { Alert, AlertTitle } from '@offscreen/design-system';
import { catchError } from 'next/error';
import { notFound } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useConcealment } from '../hooks/use-concealment';
import { useErrorReport } from '../hooks/use-error-report';
import { useIsNarrow } from '../hooks/use-is-narrow';
import { usePanelChoice } from '../hooks/use-panel-choice';
import { type PanelName, panelsAfterToggle, panelsShown } from '../panels';
import { InspectionSession } from './inspection-session';
import { WorkbenchLayout } from './workbench-layout';

interface WorkbenchShellProps {
  storyId: string | undefined;
  ownerTag: string;
  /** Panels start open and a refusal is "not found". */
  standalone: boolean;
  children: ReactNode;
}

/** The side panels around the children, and the session that fills those that are open. */
export function WorkbenchShell({
  storyId,
  ownerTag,
  standalone,
  children,
}: WorkbenchShellProps) {
  const identity = JSON.stringify([ownerTag, storyId]);
  const { concealed, conceal, rootRef, centerRef } = useConcealment(identity);
  const { open, choose } = usePanelChoice(standalone);
  const isNarrow = useIsNarrow();
  const shown = panelsShown(open, isNarrow);
  const toggle = (name: PanelName) => {
    choose(panelsAfterToggle(open, name, isNarrow));
  };
  const [documentsElement, setDocumentsElement] = useState<HTMLElement | null>(
    null,
  );
  const [agentElement, setAgentElement] = useState<HTMLElement | null>(null);
  if (concealed && standalone) {
    notFound();
  }
  const canInspect = storyId !== undefined && !concealed;
  const refs = { documents: setDocumentsElement, agent: setAgentElement };
  return (
    <>
      <WorkbenchLayout
        rootRef={rootRef}
        centerRef={centerRef}
        center={children}
        panels={
          canInspect
            ? { open: shown, narrow: isNarrow, onToggle: toggle, refs }
            : undefined
        }
      />
      {/* Beside the layout, not around it: restarting a session leaves the center alone. */}
      {canInspect && (shown.documents || shown.agent) && (
        <SessionBoundary key={identity}>
          <InspectionSession
            storyId={storyId}
            ownerTag={ownerTag}
            documentsElement={shown.documents ? documentsElement : null}
            agentElement={shown.agent ? agentElement : null}
            onConcealed={conceal}
          />
        </SessionBoundary>
      )}
    </>
  );
}

/** Keeps a defect in the panels away from the player's page (SWB-4). */
const SessionBoundary = catchError((_props: object, { error }) => (
  <BrokenSession error={error} />
));

function BrokenSession({ error }: { error: unknown }) {
  useErrorReport(error);
  return (
    <Alert role="alert" variant="destructive">
      <AlertTitle>The developer panels cannot be shown.</AlertTitle>
    </Alert>
  );
}
