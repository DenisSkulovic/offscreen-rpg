'use client';

import type { ReactNode, Ref } from 'react';
import {
  Button,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@offscreen/design-system';
import { type OpenPanels, PANEL_TITLES, type PanelName } from '../panels';

const PANEL_NAMES: readonly PanelName[] = ['documents', 'agent'];

const elementId = (name: PanelName) => `workbench-${name}`;

// The panel library sets these as inline styles, hence the `!`.
/** Panels on top of each other, each as tall as its content, the center last. */
const STACKED_CLASS =
  'flex-col! *:data-panel:flex-none! [&>#workbench-center-panel]:order-last';
/** With nothing to drag, touch scrolling and zooming stay as on any page. */
const NORMAL_TOUCH_CLASS = 'touch-auto!';
/*
 * The center comes first in the page, so that its heading does (SWB-41), and the documents are
 * still shown before it: react-resizable-panels 4.27.1 orders its parts by `offsetLeft`, which it
 * does not document, so look in a browser after an upgrade.
 */
const DOCUMENTS_FIRST_CLASS = '[&>#workbench-documents-panel]:-order-2';
const DOCUMENTS_HANDLE_CLASS = '-order-1';

interface WorkbenchLayoutProps {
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
  const isNarrow = panels?.narrow ?? false;
  const isResizable =
    !!panels && !isNarrow && (panels.open.documents || panels.open.agent);
  const touch = isResizable ? '' : NORMAL_TOUCH_CLASS;

  const side = (name: PanelName) =>
    panels?.open[name] && (
      <SidePanel key={name} name={name} elementRef={panels.refs[name]} />
    );
  const handle = (name: PanelName) =>
    isResizable &&
    panels.open[name] && (
      <ResizableHandle
        key={`${name}-handle`}
        aria-label={`Resize ${PANEL_TITLES[name].toLowerCase()} panel`}
        className={name === 'documents' ? DOCUMENTS_HANDLE_CLASS : ''}
        withHandle
      />
    );

  return (
    <div ref={rootRef} className="w-full">
      {panels && <PanelToggles open={panels.open} onToggle={panels.onToggle} />}
      <ResizablePanelGroup
        id="workbench-panels"
        orientation="horizontal"
        disabled={isNarrow}
        className={`${DOCUMENTS_FIRST_CLASS} ${touch} ${isNarrow ? STACKED_CLASS : ''}`}
        style={{ height: 'auto', overflow: 'visible' }}
      >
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
        {side('documents')}
        {handle('documents')}
        {handle('agent')}
        {side('agent')}
      </ResizablePanelGroup>
    </div>
  );
}

interface PanelTogglesProps {
  open: OpenPanels;
  onToggle: (name: PanelName) => void;
}

function PanelToggles({ open, onToggle }: PanelTogglesProps) {
  return (
    <div role="group" aria-label="Developer panels" className="flex gap-2 p-2">
      {PANEL_NAMES.map((name) => (
        <Button
          key={name}
          variant={open[name] ? 'default' : 'outline'}
          aria-pressed={open[name]}
          aria-controls={open[name] ? elementId(name) : undefined}
          onClick={() => {
            onToggle(name);
          }}
        >
          {PANEL_TITLES[name]}
        </Button>
      ))}
    </div>
  );
}

interface SidePanelProps {
  name: PanelName;
  elementRef: Ref<HTMLElement>;
}

/** An empty element for one panel's content. */
function SidePanel({ name, elementRef }: SidePanelProps) {
  return (
    <ResizablePanel
      id={`${elementId(name)}-panel`}
      defaultSize="25%"
      minSize="15%"
    >
      <aside
        id={elementId(name)}
        ref={elementRef}
        aria-label={PANEL_TITLES[name]}
        className="p-2"
      />
    </ResizablePanel>
  );
}
