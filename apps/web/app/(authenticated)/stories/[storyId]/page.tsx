import { requireUser } from '@/src/server/session';

export default async function StoryDetailPage({
  params,
}: {
  params: Promise<{ storyId: string }>;
}) {
  await requireUser();
  const { storyId } = await params;
  return (
    <main>
      <h1>Story</h1>
      <p className="placeholder">Story {storyId} detail will live here.</p>
    </main>
  );
}