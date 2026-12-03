import { requireUser } from '@/src/server/session';

export default async function NewStoryPage() {
  await requireUser();
  return (
    <main>
      <h1>New story</h1>
      <p className="placeholder">Story creation will live here.</p>
    </main>
  );
}