'use client';

import { type ReactNode, type Ref, useSyncExternalStore } from 'react';
import {
  Button,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@offscreen/design-system';

export type PanelName = 'documents' | 'agent';
export type OpenPanels = Record<PanelName, boolean>;

const PANEL_NAMES: readonly PanelName[] = ['documents', 'agent'];
const LABELS: Record<PanelName, string> = {
  documents: 'Documents',
  agent: 'Agent execution',
};
const ELEMENT_IDS: Record<PanelName, string> = {
  documents: 'workbench-documents',
  agent: 'workbench-agent',
};

const RESIZE_LABELS: Record<PanelName, string> = {
  documents: 'Resize documents panel',
  agent: 'Resize agent execution panel',
};

// The panel library sets these as inline styles, hence the `!`.
/** Panels on top of each other, each as tall as its content, the center last. */
const STACKED =
  'flex-col! *:data-panel:flex-none! [&>#workbench-center-panel]:order-last';
/** With nothing to drag, touch scrolling and zooming stay as on any page. */
const NORMAL_TOUCH = 'touch-auto!';

const NARROW_QUERY = '(max-width: 1023px)';

function watchWidth(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/** Too narrow for columns: one side panel at a time, above the center. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

/** The buttons that open and close the side panels. */
function PanelToggles({
  open,
  onToggle,
  statusRef,
}: Readonly<{
  open: OpenPanels;
  onToggle: (name: PanelName) => void;
  statusRef: Ref<HTMLParagraphElement>;
}>) {
  return (
    <div role="group" aria-label="Developer panels" className="flex gap-2 p-2">
      {/* Here before any read starts, so screen readers announce its changes. */}
      <p role="status" ref={statusRef} className="sr-only" />
      {PANEL_NAMES.map((name) => (
        <Button
          key={name}
          type="button"
          variant={open[name] ? 'default' : 'outline'}
          aria-pressed={open[name]}
          aria-controls={open[name] ? ELEMENT_IDS[name] : undefined}
          onClick={() => {
            onToggle(name);
          }}
        >
          {LABELS[name]}
        </Button>
      ))}
    </div>
  );
}

export interface WorkbenchLayoutProps {
  rootRef: Ref<HTMLDivElement>;
  /** The main content: focus moves here when a focused panel is removed. */
  centerRef: Ref<HTMLDivElement>;
  center: ReactNode;
  /** Absent: there is nothing to inspect, so only the center is shown. */
  panels?:
    | {
        open: OpenPanels;
        narrow: boolean;
        onToggle: (name: PanelName) => void;
        /** Receive the empty panel elements; the content is put into them. */
        refs: Record<PanelName, Ref<HTMLElement>>;
        /** Receives the polite status region; the session puts what is loading into it. */
        statusRef: Ref<HTMLParagraphElement>;
      }
    | undefined;
}

/**
 * Narrow and wide screens use the same elements, and the center keeps the same place among
 * them whatever the side panels do, so React never remounts it. The group is as tall as
 * its content and the center does not clip, so the page scrolls as it does without panels.
 */
export function WorkbenchLayout({
  rootRef,
  centerRef,
  center,
  panels,
}: WorkbenchLayoutProps) {
  const narrow = panels?.narrow ?? false;
  const resizable =
    !!panels && !narrow && (panels.open.documents || panels.open.agent);
  const touch = resizable ? '' : NORMAL_TOUCH;

  const side = (name: PanelName) =>
    panels?.open[name] && (
      <ResizablePanel
        key={name}
        id={`${ELEMENT_IDS[name]}-panel`}
        defaultSize="25%"
        minSize="15%"
      >
        <aside
          id={ELEMENT_IDS[name]}
          ref={panels.refs[name]}
          aria-label={LABELS[name]}
          className="p-2"
        />
      </ResizablePanel>
    );
  const handle = (name: PanelName) =>
    resizable &&
    panels.open[name] && (
      <ResizableHandle
        key={`${name}-handle`}
        aria-label={RESIZE_LABELS[name]}
        withHandle
      />
    );

  return (
    <div ref={rootRef} className="w-full">
      {panels && (
        <PanelToggles
          open={panels.open}
          onToggle={panels.onToggle}
          statusRef={panels.statusRef}
        />
      )}
      <ResizablePanelGroup
        id="workbench-panels"
        orientation="horizontal"
        disabled={narrow}
        className={`${touch} ${narrow ? STACKED : ''}`}
        style={{ height: 'auto', overflow: 'visible' }}
      >
        {side('documents')}
        {handle('documents')}
        <ResizablePanel
          key="center"
          id="workbench-center-panel"
          minSize="30%"
          className={touch}
          style={{ overflow: 'visible' }}
        >
          <div id="workbench-center" ref={centerRef} tabIndex={-1}>
            {center}
          </div>
        </ResizablePanel>
        {handle('agent')}
        {side('agent')}
      </ResizablePanelGroup>
    </div>
  );
}
