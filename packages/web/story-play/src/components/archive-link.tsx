import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { archiveAvailableOptions } from '../queries';

export function ArchiveLink({
  storyId,
  ownerTag,
  passage,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  passage: number | null;
}>) {
  const available = useQuery(
    archiveAvailableOptions(ownerTag, storyId, passage),
  );
  return available.data ? (
    <Link href={`/stories/${storyId}/archive`} className="underline">
      Archive
    </Link>
  ) : null;
}
