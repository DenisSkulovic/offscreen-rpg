'use client';

import { notFound } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useAttemptPick } from '../hooks/use-attempt-pick';
import { useConcealment } from '../hooks/use-concealment';
import { useIsNarrow } from '../hooks/use-is-narrow';
import { usePanelChoice } from '../hooks/use-panel-choice';
import { type PanelName, panelsAfterToggle, panelsShown } from '../panels';
import { InspectionSession } from './inspection-session';
import { WorkbenchLayout } from './workbench-layout';

export function WorkbenchShell({
  storyId,
  ownerTag,
  standalone,
  children,
}: Readonly<{
  storyId: string | undefined;
  ownerTag: string;
  /** Panels start open and a refusal is "not found". */
  standalone: boolean;
  children: ReactNode;
}>) {
  const identity = JSON.stringify([ownerTag, storyId]);
  const { attempt, pickAttempt } = useAttemptPick();
  const { concealed, conceal, rootRef, centerRef } = useConcealment(identity);
  const [open, setOpen] = usePanelChoice(standalone);
  const narrow = useIsNarrow();
  const shown = panelsShown(open, narrow);
  const toggle = (name: PanelName) => {
    setOpen(panelsAfterToggle(open, name, narrow));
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
            ? { open: shown, narrow, onToggle: toggle, refs }
            : undefined
        }
      />
      {/* Beside the layout, not around it: restarting a session leaves the center alone. */}
      {canInspect && (shown.documents || shown.agent) && (
        <InspectionSession
          key={identity}
          storyId={storyId}
          ownerTag={ownerTag}
          documentsElement={shown.documents ? documentsElement : null}
          agentElement={shown.agent ? agentElement : null}
          attempt={attempt}
          onPickAttempt={pickAttempt}
          onConcealed={conceal}
        />
      )}
    </>
  );
}
