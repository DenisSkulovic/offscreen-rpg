import { Page, PageHeader } from '@offscreen/design-system';

/** Shown instead of any Control content when admission could not be checked (ADW-2). */
export function ControlUnavailable() {
  return (
    <Page width="form">
      <PageHeader title="Offscreen Control" />
      <p role="alert">Control is unavailable right now. Reload to try again.</p>
    </Page>
  );
}
