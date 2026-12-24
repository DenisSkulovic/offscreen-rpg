'use client';

import { TextLink } from '@offscreen/design-system';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { archiveAvailableOptions } from '../queries';

interface ArchiveLinkProps {
  storyId: string;
  ownerTag: string;
  passage: number | null;
}

/** Shown only where the archive answers (SPW-4). */
export function ArchiveLink({ storyId, ownerTag, passage }: ArchiveLinkProps) {
  const available = useQuery(
    archiveAvailableOptions(ownerTag, storyId, passage),
  );
  return (
    available.data && (
      <TextLink render={<Link href={`/stories/${storyId}/archive`} />}>
        Archive
      </TextLink>
    )
  );
}
