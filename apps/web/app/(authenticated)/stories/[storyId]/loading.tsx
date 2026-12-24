import { Loading, Page, PageHeader, Skeleton } from '@offscreen/design-system';

/** Shown while the story's first view is read on the server, so the page is never blank. */
export default function StoryLoading() {
  return (
    <Page width="prose">
      <PageHeader title="Loading…" />
      <Loading label="Loading the story">
        <Skeleton className="h-48 w-full" />
      </Loading>
    </Page>
  );
}
