'use client';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import type { AgentTab } from '../components/agent-panel';
import { InspectionSession } from '../components/inspection-session';
import {
  type OpenPanels,
  type PanelName,
  useIsNarrow,
  WorkbenchLayout,
} from '../components/workbench-layout';

/** The URL state. Without `attempt` the screen follows the latest one. */
export type WorkbenchSelection = {
  attempt?: string | undefined;
  tab?: string | undefined;
};

export type WorkbenchScreenProps = {
  storyId: string;
  ownerTag: string;
  initial?: WorkbenchSelection;
};

export type EmbeddedWorkbenchProps = {
  /** Absent until the story is known: only the children are shown. */
  storyId: string | undefined;
  ownerTag: string;
  /** The player screen. Never remounted by anything the panels do. */
  children: ReactNode;
};

/** The developer panels around a player screen. They start closed. */
export function EmbeddedWorkbench(props: EmbeddedWorkbenchProps) {
  return <WorkbenchShell {...props} standalone={false} />;
}

/** The deep link. A new identity or story starts from nothing. */
export function WorkbenchScreen(props: WorkbenchScreenProps) {
  return (
    <main className="w-full p-4">
      <WorkbenchShell
        key={JSON.stringify([props.ownerTag, props.storyId])}
        {...props}
        standalone
      >
        <div className="space-y-4 p-2">
          <h1 className="text-xl font-semibold">Story workbench</h1>
          <nav aria-label="Story">
            <Link href={`/stories/${props.storyId}`} className="underline">
              Go to Now
            </Link>
          </nav>
        </div>
      </WorkbenchShell>
    </main>
  );
}

const ALL_CLOSED: OpenPanels = { documents: false, agent: false };
const ALL_OPEN: OpenPanels = { documents: true, agent: true };

/** Only which panels are open is remembered. Nothing read from a story is stored. */
const SAVED_PANELS_KEY = 'offscreen.workbench.panels';

function loadSavedPanels(): OpenPanels {
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(SAVED_PANELS_KEY) ?? 'null',
    ) as Partial<OpenPanels> | null;
    return {
      documents: saved?.documents === true,
      agent: saved?.agent === true,
    };
  } catch {
    return ALL_CLOSED;
  }
}

function savePanels(open: OpenPanels) {
  try {
    window.localStorage.setItem(SAVED_PANELS_KEY, JSON.stringify(open));
  } catch {
    // Storage is full or blocked: the choice lasts until the page is left.
  }
}

/** What belongs to one signed-in user looking at one story. */
type Inspection = {
  identity: string;
  attempt: string | undefined;
  tab: AgentTab;
  /** The API answered 404: no grant, or no such story. */
  concealed: boolean;
};

const startInspection = (
  identity: string,
  initial: WorkbenchSelection = {},
): Inspection => ({
  identity,
  attempt: initial.attempt,
  tab:
    initial.tab === 'preview' || initial.tab === 'usage'
      ? initial.tab
      : 'execution',
  concealed: false,
});

function WorkbenchShell({
  storyId,
  ownerTag,
  initial,
  standalone,
  children,
}: Readonly<
  EmbeddedWorkbenchProps & {
    initial?: WorkbenchSelection;
    /** Panels start open, the URL follows the selection, a refusal is "not found". */
    standalone: boolean;
  }
>) {
  const identity = JSON.stringify([ownerTag, storyId ?? null]);
  const [inspection, setInspection] = useState(() =>
    startInspection(identity, initial),
  );
  // Reset while rendering, so nothing is ever drawn with another story's selection.
  if (inspection.identity !== identity) {
    setInspection(startInspection(identity));
  }
  const { attempt, tab, concealed } = inspection;
  const change = (changes: Partial<Inspection>) =>
    setInspection((current) => ({ ...current, ...changes }));

  const [open, setOpen] = useState(standalone ? ALL_OPEN : ALL_CLOSED);
  // After mount, because the server render has no storage.
  useEffect(() => {
    if (!standalone) {
      setOpen(loadSavedPanels());
    }
  }, [standalone]);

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
    if (!standalone) {
      savePanels(next);
    }
  };

  const [documentsElement, setDocumentsElement] = useState<HTMLElement | null>(
    null,
  );
  const [agentElement, setAgentElement] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!standalone) {
      return;
    }
    const url = new URL(window.location.href);
    if (attempt) {
      url.searchParams.set('attempt', attempt);
    } else {
      url.searchParams.delete('attempt');
    }
    url.searchParams.set('tab', tab);
    window.history.replaceState(window.history.state, '', url);
  }, [standalone, attempt, tab]);

  if (concealed && standalone) {
    notFound();
  }

  const canInspect = storyId !== undefined && !concealed;
  return (
    <>
      <WorkbenchLayout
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
          attempt={attempt}
          onPickAttempt={(picked) => change({ attempt: picked })}
          tab={tab}
          onTabChange={(next) => change({ tab: next })}
          onConcealed={() => change({ concealed: true })}
        />
      )}
    </>
  );
}
