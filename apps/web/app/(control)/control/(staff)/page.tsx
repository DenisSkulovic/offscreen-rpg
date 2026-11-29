import Link from 'next/link';
import { requireAdminActor } from '@/src/server/admin-actor';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { AdminCaseQueue } from '@/src/features/admin/case-queue';
import { AdminGovernancePanel } from '@/src/features/admin/governance-panel';
import { AdminUsageLookup } from '@/src/features/admin/usage-lookup';

export default async function ControlHomePage() {
  const { self, ownerTag } = await requireAdminActor();
  return (
    <OwnerPageBoundary purpose="staff" tag={ownerTag}>
      <main>
        <h1>Command overview</h1>
        <p>
          Session is active. Resource reads stay Nest-authorized. Start with an
          exact player reference.
        </p>
        <ul>
          <li>
            <Link href="/control/players">Player 360 lookup</Link>
          </li>
        </ul>
        <p>
          Families:{' '}
          {self.workspaceFamilies.length > 0
            ? self.workspaceFamilies.join(', ')
            : 'none yet'}
        </p>
        <AdminGovernancePanel self={self} />
        <AdminCaseQueue self={self} />
        <AdminUsageLookup self={self} />
      </main>
    </OwnerPageBoundary>
  );
}
