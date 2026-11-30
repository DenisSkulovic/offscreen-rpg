import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { EnterAdminSessionButton } from '@/src/features/admin/enter-admin-session';
import {
  resolveSafeControlDestination,
  signInHrefForControl,
} from '@/src/features/admin/safe-control-destination';
import { z } from 'zod';
import { bootstrapNestIdentity } from '@/src/server/nest-reader';
import { parseNestJson } from '@/src/server/parse-nest-json';
import { NestProtocolError } from '@/src/server/nest-errors';
import { AuthenticatedQueryProvider } from '@/src/features/session/authenticated-query-provider';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { adminSelfV1Schema } from '@offscreen/admin-interface/admin';

const playerSelfSchema = z.object({ id: z.string() });

/**
 * Deliberate Admin enter surface. Requires a player session; never grants
 * staff from layout alone. Actual privileged cookie is minted by Nest POST.
 */
export default async function ControlEnterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next: nextRaw } = await searchParams;
  const returnTo = resolveSafeControlDestination(nextRaw ?? '/control');
  const cookie = (await headers()).get('cookie') ?? '';

  const { response: me, ownerTag } = await bootstrapNestIdentity(
    cookie,
    'player',
  );
  if (me.status === 401) {
    redirect(signInHrefForControl('/control/enter'));
  }
  if (!me.ok) {
    return (
      <main>
        <h1>Offscreen Control</h1>
        <p role="alert">Account service unavailable. Try again shortly.</p>
        <p>
          <Link href="/">Home</Link>
        </p>
      </main>
    );
  }

  // An unmarked or tagless success cannot create a player owner.
  if (ownerTag === null) {
    throw new NestProtocolError('Player bootstrap lacked an owner tag');
  }
  const player = await parseNestJson(me, playerSelfSchema);

  // Separate observational staff bootstrap; a staff failure is never permission.
  const { response: adminMe } = await bootstrapNestIdentity(cookie, 'staff');
  if (adminMe.ok) {
    const self = adminSelfV1Schema.safeParse(await adminMe.json());
    if (self.success) {
      redirect(returnTo === '/control/enter' ? '/control' : returnTo);
    }
  }

  return (
    <main>
      <p className="eyebrow">Offscreen Control</p>
      <h1>Enter staff mode</h1>
      <p>
        You are signed in as a player identity. Starting Admin requires an
        enrolled staff principal and a recent sign-in.
      </p>
      <AuthenticatedQueryProvider viewerId={player.id} ownerTag={ownerTag}>
        <OwnerPageBoundary purpose="player" tag={ownerTag}>
          <EnterAdminSessionButton returnTo={returnTo} />
        </OwnerPageBoundary>
      </AuthenticatedQueryProvider>
      <p>
        <Link href="/stories">Back to stories</Link>
        {' · '}
        <Link href="/">Home</Link>
      </p>
    </main>
  );
}
