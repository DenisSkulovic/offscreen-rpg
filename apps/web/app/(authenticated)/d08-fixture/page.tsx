import { notFound } from 'next/navigation';
import { requireViewer } from '@/src/server/viewer';
import { readD08Fixture, selectedD08Binding } from '@/src/server/d08-reader';
import { applyNestRoutePolicy } from '@/src/server/nest-reader';
import {
  NestOwnerChangedError,
  NestProtocolError,
  NestTransientError,
} from '@/src/server/nest-errors';
import type {
  D08Outcome,
  D08ReadRoute,
} from '@/src/features/developer-tools/d08-fixture/protocol';
import {
  D08FixtureView,
  type D08Initial,
} from '@/src/features/developer-tools/d08-fixture/view';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';

export const dynamic = 'force-dynamic';

/** Only an ok DTO or a neutral 404 is admitted; every other outcome aborts the render. */
function admit(outcome: D08Outcome): D08Initial {
  switch (outcome.kind) {
    case 'ok':
      return { kind: 'ok', dto: outcome.dto };
    case 'denied':
      return applyNestRoutePolicy(401);
    case 'changed':
      throw new NestOwnerChangedError();
    case 'unavailable':
      throw new NestTransientError(503, 'D08 fixture unavailable');
    case 'protocol':
      throw new NestProtocolError('D08 fixture response was invalid');
    case 'refused':
      if (outcome.status === 404) return { kind: 'neutral' };
      throw new NestTransientError(outcome.status, 'D08 fixture refused');
  }
}

export default async function D08FixturePage() {
  if (selectedD08Binding() === null) notFound();
  const viewer = await requireViewer();
  // Serial reads: one permit, never concurrent. Nothing private is returned before both are admitted.
  const read = async (route: D08ReadRoute) =>
    admit(await readD08Fixture(viewer, route));
  const initialAlpha = await read('alpha');
  const initialBeta = await read('beta');
  return (
    <OwnerPageBoundary purpose="player" tag={viewer.ownerTag}>
      <D08FixtureView initialAlpha={initialAlpha} initialBeta={initialBeta} />
    </OwnerPageBoundary>
  );
}
