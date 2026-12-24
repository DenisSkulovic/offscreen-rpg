import { Loading, Page, PageHeader, Skeleton } from '@offscreen/design-system';

/** Shown while the server checks whether the workbench exists for this user. */
export default function WorkbenchLoading() {
  return (
    <Page width="full">
      <PageHeader title="Story workbench" />
      <Loading label="Loading the workbench">
        <Skeleton className="h-48 w-full" />
      </Loading>
    </Page>
  );
}
