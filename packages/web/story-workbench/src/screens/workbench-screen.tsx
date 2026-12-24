'use client';

import { Page, PageHeader, TextLink } from '@offscreen/design-system';
import Link from 'next/link';
import { WorkbenchShell } from '../components/workbench-shell';

interface WorkbenchScreenProps {
  storyId: string;
  ownerTag: string;
}

/** The deep link: both panels open around a link back to the story. */
export function WorkbenchScreen({ storyId, ownerTag }: WorkbenchScreenProps) {
  return (
    <Page width="full">
      <PageHeader title="Story workbench" />
      <WorkbenchShell storyId={storyId} ownerTag={ownerTag} standalone>
        <nav aria-label="Story" className="p-2">
          <TextLink render={<Link href={`/stories/${storyId}`} />}>
            Go to Now
          </TextLink>
        </nav>
      </WorkbenchShell>
    </Page>
  );
}
