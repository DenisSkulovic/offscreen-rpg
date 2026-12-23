import Link from 'next/link';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import { archiveHref } from '../address';
import { TEXT_LINK } from './text-link.styles';

/** What the address names cannot be read; no retry is offered, because none can succeed (LW-14). */
export function NotAvailable({
  storyId,
  offersLatest,
}: Readonly<{ storyId: string; offersLatest: boolean }>) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>This is not available.</EmptyTitle>
        <EmptyDescription>
          The address names something this archive does not hold.
        </EmptyDescription>
      </EmptyHeader>
      {offersLatest ? (
        <Link href={archiveHref(storyId)} className={TEXT_LINK}>
          Go to the latest passage
        </Link>
      ) : null}
    </Empty>
  );
}
