import { Loading, Skeleton } from '@offscreen/design-system';

/** Loading is announced as loading; it never reads as an empty collection. */
export function StoriesSkeleton() {
  return (
    <Loading label="Loading your stories" className="space-y-3">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </Loading>
  );
}
