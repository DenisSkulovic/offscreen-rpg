import type { ReactNode } from 'react';
import Link from 'next/link';
import { Page, PageHeader, TextLink } from '@offscreen/design-system';
import { NEW_STORY_HREF } from '../address';

interface StoriesPageProps {
  title: string;
  children: ReactNode;
}

/** The frame of Home, My stories and a start's status. New story is offered in every state (STW-2). */
export function StoriesPage({ title, children }: StoriesPageProps) {
  return (
    <Page width="form">
      <PageHeader
        title={title}
        actions={
          <TextLink render={<Link href={NEW_STORY_HREF} />}>New story</TextLink>
        }
      />
      {children}
    </Page>
  );
}
