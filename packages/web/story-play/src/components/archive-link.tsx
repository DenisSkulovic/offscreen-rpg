import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { archiveAvailableOptions } from '../queries';

export function ArchiveLink({
  storyId,
  ownerTag,
  publicationId,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  publicationId: string | null;
}>) {
  const available = useQuery(
    archiveAvailableOptions(ownerTag, storyId, publicationId),
  );
  return available.data ? (
    <Link href={`/stories/${storyId}/archive`} className="underline">
      Archive
    </Link>
  ) : null;
}
