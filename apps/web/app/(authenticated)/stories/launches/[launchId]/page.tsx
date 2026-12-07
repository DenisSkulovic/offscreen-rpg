import { LaunchStatusScreen } from '@offscreen/stories-web';
import { requireUser } from '../../../../../src/server/session';

export default async function LaunchStatusPage({
  params,
}: PageProps<'/stories/launches/[launchId]'>) {
  const { launchId } = await params;
  const { id, ownerTag } = await requireUser();
  return (
    <LaunchStatusScreen launchId={launchId} userId={id} ownerTag={ownerTag} />
  );
}
