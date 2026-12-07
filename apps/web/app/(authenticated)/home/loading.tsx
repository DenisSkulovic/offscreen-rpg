import { StoriesSkeleton } from '@offscreen/stories-web';

export default function HomeLoading() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8 sm:px-6 sm:py-12">
      <StoriesSkeleton />
    </main>
  );
}
