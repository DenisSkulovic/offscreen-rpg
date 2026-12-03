import { requireUser } from '@/src/server/session';

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <main>
      <h1>Account</h1>
      <p>
        Signed in as <strong>{user.name}</strong> ({user.email}).
      </p>
    </main>
  );
}