import Link from 'next/link';

export function StoryRefused() {
  return (
    <>
      <h1 className="text-xl font-semibold">This story is not available</h1>
      <Link href="/stories" className="underline">
        My stories
      </Link>
    </>
  );
}
