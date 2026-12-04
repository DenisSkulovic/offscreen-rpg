import Link from 'next/link';

export default function HomePage() {
  return (
    <main>
      <h1>Offscreen RPG</h1>
      <p>Interactive stories and role-playing adventures.</p>
      <p>
        <Link href="/sign-in">Sign in</Link> to your account.
      </p>
    </main>
  );
}