export type PanelName = 'documents' | 'agent';

export const PANEL_TITLES: Readonly<Record<PanelName, string>> = {
  documents: 'Documents',
  agent: 'Agent execution',
};

export type OpenPanels = Record<PanelName, boolean>;

const ALL_CLOSED: OpenPanels = { documents: false, agent: false };
export const ALL_OPEN: OpenPanels = { documents: true, agent: true };

/** The saved choice; anything that is not a saved choice leaves the panels closed. */
export function parsePanels(saved: string | null): OpenPanels {
  try {
    const parsed: unknown = JSON.parse(saved ?? 'null');
    const isOpen = (name: PanelName) =>
      typeof parsed === 'object' &&
      parsed !== null &&
      Reflect.get(parsed, name) === true;
    return { documents: isOpen('documents'), agent: isOpen('agent') };
  } catch {
    return ALL_CLOSED;
  }
}

/** A narrow screen shows one side panel at a time (SWB-18). */
export function panelsShown(open: OpenPanels, narrow: boolean): OpenPanels {
  return narrow && open.documents && open.agent
    ? { documents: false, agent: true }
    : open;
}

/** The choice after the person opens or closes one panel. */
export function panelsAfterToggle(
  open: OpenPanels,
  name: PanelName,
  narrow: boolean,
): OpenPanels {
  return {
    ...(narrow ? ALL_CLOSED : open),
    [name]: !panelsShown(open, narrow)[name],
  };
}
