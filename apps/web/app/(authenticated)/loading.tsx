import { Loading, Page, PageHeader, Skeleton } from '@offscreen/design-system';

/** Shown at once after a click, under the header, for every page without its own (WEB-66). */
export default function AreaLoading() {
  return (
    <Page width="form">
      <PageHeader title="Loading…" />
      <Loading label="Loading the page" className="space-y-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </Loading>
    </Page>
  );
}
