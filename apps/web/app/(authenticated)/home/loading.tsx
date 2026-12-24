import { Page, PageHeader } from '@offscreen/design-system';
import { StoriesSkeleton } from '@offscreen/stories-web';

export default function HomeLoading() {
  return (
    <Page width="form">
      <PageHeader title="Home" />
      <StoriesSkeleton />
    </Page>
  );
}
