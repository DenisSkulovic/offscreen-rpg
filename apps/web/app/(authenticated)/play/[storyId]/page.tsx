import { requireUser } from '@/src/server/session';

export default async function PlayPage({
  params,
}: {
  params: Promise<{ storyId: string }>;
}) {
  await requireUser();
  const { storyId } = await params;
  return (
    <main>
      <h1>Play</h1>
      <p className="placeholder">Play session for {storyId} will live here.</p>
    </main>
  );
}