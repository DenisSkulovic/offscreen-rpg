'use client';

import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useInspectionEvidence } from '../hooks/use-inspection-evidence';
import { FilesPanel } from './files-panel';
import { StepsPanel } from './steps-panel';

/** Both panels over one read of the evidence, put into the elements the layout gave. */
export function InspectionSession({
  storyId,
  ownerTag,
  documentsElement,
  agentElement,
  attempt,
  onPickAttempt,
  onConcealed,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  documentsElement: HTMLElement | null;
  agentElement: HTMLElement | null;
  attempt: string | undefined;
  onPickAttempt: (attemptId: string | undefined) => void;
  onConcealed: () => void;
}>) {
  const { concealed, changes, read, live } = useInspectionEvidence({
    storyId,
    ownerTag,
    attempt,
    withChanges: documentsElement !== null,
  });
  useLayoutEffect(() => {
    if (concealed) {
      onConcealed();
    }
  }, [concealed, onConcealed]);
  if (concealed) {
    return null;
  }
  return (
    <>
      {documentsElement &&
        createPortal(
          <>
            <h2 className="font-semibold">Documents</h2>
            <FilesPanel {...read} changes={changes} />
          </>,
          documentsElement,
        )}
      {agentElement &&
        createPortal(
          <>
            <h2 className="font-semibold">Agent execution</h2>
            <StepsPanel
              {...read}
              picked={attempt}
              onPick={onPickAttempt}
              live={live}
            />
          </>,
          agentElement,
        )}
    </>
  );
}
