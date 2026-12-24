import { useQuery } from '@tanstack/react-query';
import { FirstRead, Loading, Skeleton } from '@offscreen/design-system';
import { usePassageInAddress } from '../hooks/use-passage-in-address';
import { latestPassageOptions, type StoryArchive } from '../queries';
import { isUnavailable } from '../refusals';
import { NotAvailable } from './not-available';

/** An archive opened without a passage, when the server could not find the latest one (LW-2). */
export function LatestPassage({ archive }: { archive: StoryArchive }) {
  const latest = useQuery(latestPassageOptions(archive));
  const passage = latest.data?.items[0]?.number;
  usePassageInAddress(archive.storyId, passage);

  // Failures first: an empty answer is not worth keeping when a later read fails.
  if (isUnavailable(latest.error)) {
    return <NotAvailable />;
  }
  if (latest.isSuccess && passage === undefined) {
    return <p>This story has no passages yet.</p>;
  }
  return (
    <FirstRead
      // A passage that was found is on its way into the address: no failure any more.
      key={passage}
      failed={latest.isError}
      title="The latest passage could not be loaded."
      onRetry={latest.refetch}
      retrying={latest.isFetching}
    >
      <Loading label="Finding the latest passage">
        <Skeleton className="h-48" />
      </Loading>
    </FirstRead>
  );
}
