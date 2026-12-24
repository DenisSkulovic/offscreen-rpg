'use client';

import type { ReactNode } from 'react';
import { WorkbenchShell } from './workbench-shell';

interface EmbeddedWorkbenchProps {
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
