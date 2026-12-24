'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { WorkbenchShell } from '../components/workbench-shell';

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
