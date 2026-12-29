import Link from 'next/link';
import { TextLink } from '@offscreen/design-system';
import { launchStatusHref } from '../address';

/** Tells of the tab's start whose outcome is not known, and offers to check it (STW-3, STW-84). */
export function UnconfirmedStart({ clientKey }: { clientKey: string }) {
  return (
    <p>
      A story you started in this tab is not confirmed yet.{' '}
      <TextLink render={<Link href={launchStatusHref(clientKey)} />}>
        Check status
      </TextLink>
    </p>
  );
}
