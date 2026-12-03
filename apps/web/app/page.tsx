import Link from 'next/link';

export default function HomePage() {
  return (
    <main>
      <h1>Offscreen RPG</h1>
      <p>
        A text-based role-playing game inspired by The Elder Scrolls III:
        Morrowind.
      </p>
      <p>
        <Link href="/sign-in">Sign in</Link> to reach your stories and library.
      </p>
    </main>
  );
}