/* eslint-disable -- disposable investigation specimen, not product source */
import { headers } from 'next/headers';
import { requireUser } from '@repo/apps/web/src/server/session';
import { PageIdentity } from '@repo/work/designs/open/first-story-experience/specimens/session-isolation/candidate/owner-scope';
import { OwnerScope } from '@repo/packages/web/authn/src/owner-scope';
import { PrivateScreen } from './screen';

export async function ServerPage({ variant, page }) {
  const { ownerTag } = await requireUser();
  const response = await fetch(`http://game-api:3001/api/private/${page}`, {
    headers: {
      cookie: (await headers()).get('cookie') ?? '',
      'x-offscreen-owner': ownerTag,
      'x-ssr': '1',
    },
    cache: 'no-store',
  });
  const initial = page !== 'n' && response.ok ? (await response.json()).text : undefined;
  const screen = (
    <PrivateScreen variant={variant} page={page} ownerTag={ownerTag} initial={initial} />
  );
  if (variant === 'v1') return <PageIdentity ownerTag={ownerTag}>{screen}</PageIdentity>;
  if (variant === 'v2') {
    return (
      <OwnerScope key={ownerTag} ownerTag={ownerTag}>
        {screen}
      </OwnerScope>
    );
  }
  return screen;
}
