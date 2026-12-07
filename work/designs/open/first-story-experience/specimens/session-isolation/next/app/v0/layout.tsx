/* eslint-disable -- disposable investigation specimen, not product source */
// Incumbent: the production authenticated layout, same imports and same shape.
import { requireUser } from '@repo/apps/web/src/server/session';
import { OwnerScope } from '@repo/packages/web/authn/src/owner-scope';
import { LayoutTag } from '@fixture/provider-tag';

export default async function Layout({ children }) {
  const { ownerTag } = await requireUser();
  return (
    <OwnerScope key={ownerTag} ownerTag={ownerTag}>
      <LayoutTag tag={ownerTag}>{children}</LayoutTag>
    </OwnerScope>
  );
}
