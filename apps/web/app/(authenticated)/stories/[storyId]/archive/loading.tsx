import { Loading, Page, PageHeader, Skeleton } from '@offscreen/design-system';

/** Shown while the archive's first view is read on the server, so the page is never blank. */
export default function ArchiveLoading() {
  return (
    <Page width="wide">
      <PageHeader title="Archive" />
      <Loading label="Loading the archive">
        <Skeleton className="h-48 w-full" />
      </Loading>
    </Page>
  );
}
