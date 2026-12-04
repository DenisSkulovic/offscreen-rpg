import type { CurrentUser } from '@offscreen/authn/schemas';
import { SignOutButton } from './components/sign-out-button';

export function AccountScreen({ user }: Readonly<{ user: CurrentUser }>) {
  return (
    <main>
      <h1>Account</h1>
      <p>
        Signed in as <strong>{user.name}</strong> ({user.email}).
      </p>
      <SignOutButton />
    </main>
  );
}
