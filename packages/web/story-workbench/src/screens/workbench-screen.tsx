'use client';

import Link from 'next/link';
import { notFound, useSearchParams } from 'next/navigation';
import { type ReactNode, useRef, useState, useSyncExternalStore } from 'react';
import { type AgentTab, agentTab } from '../components/agent-panel';
import { InspectionSession } from '../components/inspection-session';
import {
  type OpenPanels,
  type PanelName,
  useIsNarrow,
  WorkbenchLayout,
} from '../components/workbench-layout';

export interface WorkbenchScreenProps {
  storyId: string;
  ownerTag: string;
}

export interface EmbeddedWorkbenchProps {
  /** Absent until the story is known: only the children are shown. */
  storyId: string | undefined;
  ownerTag: string;
  /** The player screen. Never remounted by anything the panels do. */
  children: ReactNode;
}

/** The developer panels around a player screen. They start closed. */
export function EmbeddedWorkbench(props: EmbeddedWorkbenchProps) {
  return <WorkbenchShell {...props} standalone={false} />;
}

/** The deep link: both panels open around a link back to the story. */
export function WorkbenchScreen(props: WorkbenchScreenProps) {
  return (
    <main className="w-full p-4">
      <h1 className="p-2 text-xl font-semibold">Story workbench</h1>
      <WorkbenchShell {...props} standalone>
        <nav aria-label="Story" className="p-2">
          <Link
            href={`/stories/${props.storyId}`}
            className="text-link underline underline-offset-4"
          >
            Go to Now
          </Link>
        </nav>
      </WorkbenchShell>
    </main>
  );
}

const ALL_CLOSED: OpenPanels = { documents: false, agent: false };
const ALL_OPEN: OpenPanels = { documents: true, agent: true };

/** Only which panels are open is remembered. Nothing read from a story is stored. */
const SAVED_PANELS_KEY = 'offscreen.workbench.panels';
function subscribeToSavedPanels(listener: () => void) {
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener('storage', listener);
  };
}

function readSavedPanels(): string | null {
  try {
    return window.localStorage.getItem(SAVED_PANELS_KEY);
  } catch {
    return null;
  }
}

function parsePanels(saved: string | null): OpenPanels {
  try {
    const parsed: unknown = JSON.parse(saved ?? 'null');
    const isOpen = (name: keyof OpenPanels) =>
      typeof parsed === 'object' &&
      parsed !== null &&
      Reflect.get(parsed, name) === true;
    return { documents: isOpen('documents'), agent: isOpen('agent') };
  } catch {
    return ALL_CLOSED;
  }
}

function savePanels(open: OpenPanels) {
  try {
    window.localStorage.setItem(SAVED_PANELS_KEY, JSON.stringify(open));
  } catch {
    // Storage is full or blocked: the choice lasts while this screen is shown.
  }
}

/**
 * Which panels are open. The deep link starts with both; embedded panels follow the saved
 * choice (none on the server render, which has no storage) until one is made here.
 */
function usePanelChoice(
  standalone: boolean,
): [OpenPanels, (next: OpenPanels) => void] {
  const [chosen, setChosen] = useState<OpenPanels>();
  const saved = parsePanels(
    useSyncExternalStore(subscribeToSavedPanels, readSavedPanels, () => null),
  );
  const choose = (next: OpenPanels) => {
    setChosen(next);
    if (!standalone) {
      savePanels(next);
    }
  };
  return [chosen ?? (standalone ? ALL_OPEN : saved), choose];
}

/**
 * The selection lives in the address. Each change is a history entry; Next keeps
 * `useSearchParams` in step with native `pushState` without a server round trip.
 */
function pushSelection(changes: {
  attempt?: string | undefined;
  tab?: AgentTab;
}) {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) {
      url.searchParams.delete(name);
    } else {
      url.searchParams.set(name, value);
    }
  }
  window.history.pushState(null, '', url);
}

/**
 * Before the panels go: focus in them, or already lost because the evidence it was on is gone,
 * moves to the content they surround.
 */
function keepFocusInCenter(
  root: HTMLElement | null,
  center: HTMLElement | null,
) {
  const focused = document.activeElement;
  const inPanels = !!root?.contains(focused) && !center?.contains(focused);
  if (inPanels || focused === null || focused === document.body) {
    center?.focus({ preventScroll: true });
  }
}

function WorkbenchShell({
  storyId,
  ownerTag,
  standalone,
  children,
}: Readonly<
  EmbeddedWorkbenchProps & {
    /** Panels start open and a refusal is "not found". */
    standalone: boolean;
  }
>) {
  const identity = JSON.stringify([ownerTag, storyId]);
  const search = useSearchParams();
  const attempt = search.get('attempt') ?? undefined;
  const tab = agentTab(search.get('tab'));

  /** The identity whose reads answered 404: no grant, or no such story. */
  const [concealedIdentity, setConcealedIdentity] = useState<string>();
  const concealed = concealedIdentity === identity;

  const [open, setOpen] = usePanelChoice(standalone);

  const narrow = useIsNarrow();
  const shown =
    narrow && open.documents && open.agent
      ? { documents: false, agent: true }
      : open;
  const toggle = (name: PanelName) => {
    const next = {
      ...(narrow ? ALL_CLOSED : open),
      [name]: !shown[name],
    };
    setOpen(next);
  };

  const [documentsElement, setDocumentsElement] = useState<HTMLElement | null>(
    null,
  );
  const [agentElement, setAgentElement] = useState<HTMLElement | null>(null);
  const [statusElement, setStatusElement] = useState<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);

  const conceal = () => {
    keepFocusInCenter(rootRef.current, centerRef.current);
    setConcealedIdentity(identity);
  };

  if (concealed && standalone) {
    notFound();
  }

  const canInspect = storyId !== undefined && !concealed;
  return (
    <>
      <WorkbenchLayout
        rootRef={rootRef}
        centerRef={centerRef}
        center={children}
        panels={
          canInspect
            ? {
                open: shown,
                narrow,
                onToggle: toggle,
                refs: {
                  documents: setDocumentsElement,
                  agent: setAgentElement,
                },
                statusRef: setStatusElement,
              }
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
          statusElement={statusElement}
          attempt={attempt}
          onPickAttempt={(picked) => {
            pushSelection({ attempt: picked });
          }}
          tab={tab}
          onTabChange={(next) => {
            pushSelection({ tab: next });
          }}
          onConcealed={conceal}
        />
      )}
    </>
  );
}
