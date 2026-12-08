'use client';

import { type ReactNode, type Ref, useSyncExternalStore } from 'react';
import { Button } from '@offscreen/design-system';

export type PanelName = 'documents' | 'agent';
export type OpenPanels = Record<PanelName, boolean>;

const LABELS: Record<PanelName, string> = {
  documents: 'Documents',
  agent: 'Agent execution',
};
const ELEMENT_IDS: Record<PanelName, string> = {
  documents: 'workbench-documents',
  agent: 'workbench-agent',
};

const NARROW_QUERY = '(max-width: 1023px)';

function watchWidth(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Too narrow for columns: one side panel at a time, above the center. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

export type WorkbenchLayoutProps = {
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
};

/**
 * The center keeps the same place in the tree whatever the panels do, so React never
 * remounts it.
 */
export function WorkbenchLayout({ center, panels }: WorkbenchLayoutProps) {
  const side = (name: PanelName) =>
    panels?.open[name] && (
      <aside
        key={name}
        id={ELEMENT_IDS[name]}
        ref={panels.refs[name]}
        aria-label={LABELS[name]}
        className={
          panels.narrow
            ? 'order-first w-full p-2'
            : 'w-80 shrink-0 overflow-auto p-2'
        }
      />
    );

  return (
    <div className="w-full">
      {panels && (
        <div
          role="group"
          aria-label="Developer panels"
          className="flex gap-2 p-2"
        >
          {(Object.keys(LABELS) as PanelName[]).map((name) => (
            <Button
              key={name}
              type="button"
              variant={panels.open[name] ? 'default' : 'outline'}
              aria-pressed={panels.open[name]}
              aria-controls={panels.open[name] ? ELEMENT_IDS[name] : undefined}
              onClick={() => panels.onToggle(name)}
            >
              {LABELS[name]}
            </Button>
          ))}
        </div>
      )}
      <div className={panels?.narrow ? 'flex flex-col' : 'flex items-start'}>
        {side('documents')}
        <div key="center" id="workbench-center" className="min-w-0 flex-1">
          {center}
        </div>
        {side('agent')}
      </div>
    </div>
  );
}
