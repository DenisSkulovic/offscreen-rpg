import { Loading, Page, PageHeader, Skeleton } from '@offscreen/design-system';

/** Shown while a Control page asks the API whether it may open (ADW-9). */
export function ControlLoading() {
  return (
    <Page width="wide">
      <PageHeader title="Offscreen Control" />
      <Loading label="Loading Control">
        <Skeleton className="h-24 w-full" />
      </Loading>
    </Page>
  );
}
