'use client';

import type { Ref } from 'react';
import { ResizableHandle, ResizablePanel } from '@offscreen/design-system';
import type { PanelName } from '../panels';

export const PANEL_LABELS: Record<PanelName, string> = {
  documents: 'Documents',
  agent: 'Agent execution',
};
export const PANEL_ELEMENT_IDS: Record<PanelName, string> = {
  documents: 'workbench-documents',
  agent: 'workbench-agent',
};

const RESIZE_LABELS: Record<PanelName, string> = {
  documents: 'Resize documents panel',
  agent: 'Resize agent execution panel',
};

/** An empty element for one panel's content. */
export function SidePanel({
  name,
  elementRef,
}: Readonly<{ name: PanelName; elementRef: Ref<HTMLElement> }>) {
  return (
    <ResizablePanel
      id={`${PANEL_ELEMENT_IDS[name]}-panel`}
      defaultSize="25%"
      minSize="15%"
    >
      <aside
        id={PANEL_ELEMENT_IDS[name]}
        ref={elementRef}
        aria-label={PANEL_LABELS[name]}
        className="p-2"
      />
    </ResizablePanel>
  );
}

export function SidePanelHandle({ name }: Readonly<{ name: PanelName }>) {
  return <ResizableHandle aria-label={RESIZE_LABELS[name]} withHandle />;
}
