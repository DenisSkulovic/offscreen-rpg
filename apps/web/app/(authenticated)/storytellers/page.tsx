import { requireUser } from '@/src/server/session';

export default async function StorytellersPage() {
  await requireUser();
  return (
    <main>
      <h1>Storytellers</h1>
      <p className="placeholder">Storyteller tools will live here.</p>
    </main>
  );
}