import { Page, PageHeader } from '@offscreen/design-system';
import { Loading } from './read-states';

/** Shown while a Control page asks the API whether it may open (ADW-9). */
export function ControlLoading() {
  return (
    <Page width="wide">
      <PageHeader title="Offscreen Control" />
      <Loading what="Control" className="h-24 w-full" />
    </Page>
  );
}
