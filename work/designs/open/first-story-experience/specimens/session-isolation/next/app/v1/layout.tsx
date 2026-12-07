/* eslint-disable -- disposable investigation specimen, not product source */
import { requireUser } from '@repo/apps/web/src/server/session';
import { CandidateOwnerScope } from '@repo/work/designs/open/first-story-experience/specimens/session-isolation/candidate/owner-scope';
import { LayoutTag } from '@fixture/provider-tag';

export default async function Layout({ children }) {
  const { ownerTag } = await requireUser();
  return (
    <CandidateOwnerScope key={ownerTag} ownerTag={ownerTag}>
      <LayoutTag tag={ownerTag}>{children}</LayoutTag>
    </CandidateOwnerScope>
  );
}
