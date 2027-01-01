import { TextLink } from '@offscreen/design-system';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { storyViewOptions } from '../queries';

interface PassageWaysProps {
  storyId: string;
  ownerTag: string;
  number: number;
}

/**
 * From a past passage to the one before it and after it (SPW-136). The story says how far it has
 * gone; it is read at each visit, so that a passage published since is not skipped.
 */
export function PassageWays({ storyId, ownerTag, number }: PassageWaysProps) {
  const story = useQuery({
    ...storyViewOptions(ownerTag, storyId),
    refetchOnMount: 'always',
  });
  const current =
    story.data?.kind === 'story' ? story.data.view.passage?.number : undefined;
  const page = `/stories/${storyId}`;
  const passagePage = (other: number) => `${page}/history/${String(other)}`;
  return (
    <nav aria-label="Passages" className="flex flex-wrap gap-4">
      {number > 1 && (
        <TextLink render={<Link href={passagePage(number - 1)} rel="prev" />}>
          Previous passage
        </TextLink>
      )}
      {current !== undefined && number < current && (
        <TextLink
          render={
            <Link
              href={number + 1 === current ? page : passagePage(number + 1)}
              rel="next"
            />
          }
        >
          Next passage
        </TextLink>
      )}
    </nav>
  );
}
