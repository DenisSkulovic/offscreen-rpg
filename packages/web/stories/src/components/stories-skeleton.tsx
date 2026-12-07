import { Skeleton } from '@offscreen/design-system';

/** Loading is announced as loading; it never reads as an empty collection. */
export function StoriesSkeleton() {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading your stories</span>
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
