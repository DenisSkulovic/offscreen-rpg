'use client';

import { Button } from '@offscreen/design-system';
import type { OpenPanels, PanelName } from '../panels';
import { PANEL_ELEMENT_IDS, PANEL_LABELS } from './side-panel';

const PANEL_NAMES: readonly PanelName[] = ['documents', 'agent'];

/** The buttons that open and close the side panels. */
export function PanelToggles({
  open,
  onToggle,
}: Readonly<{
  open: OpenPanels;
  onToggle: (name: PanelName) => void;
}>) {
  return (
    <div role="group" aria-label="Developer panels" className="flex gap-2 p-2">
      {PANEL_NAMES.map((name) => (
        <Button
          key={name}
          type="button"
          variant={open[name] ? 'default' : 'outline'}
          aria-pressed={open[name]}
          aria-controls={open[name] ? PANEL_ELEMENT_IDS[name] : undefined}
          onClick={() => {
            onToggle(name);
          }}
        >
          {PANEL_LABELS[name]}
        </Button>
      ))}
    </div>
  );
}
