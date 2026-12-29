'use client';

import { askBeforeLeaving, TextLink } from '@offscreen/design-system';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { archiveAvailableOptions } from '../queries';

interface ArchiveLinkProps {
  storyId: string;
  ownerTag: string;
  passage: number | null;
  /** Given, the link says this and leads to that passage itself, not to the latest one. */
  label?: string;
}

/** Shown only where the archive answers (SPW-4). */
export function ArchiveLink({
  storyId,
  ownerTag,
  passage,
  label,
}: ArchiveLinkProps) {
  const available = useQuery(
    archiveAvailableOptions(ownerTag, storyId, passage),
  );
  return (
    available.data && (
      <TextLink
        render={
          <Link
            href={`/stories/${storyId}/archive${label ? `?passage=${String(passage)}` : ''}`}
            onNavigate={askBeforeLeaving}
          />
        }
      >
        {label ?? 'Archive'}
      </TextLink>
    )
  );
}
