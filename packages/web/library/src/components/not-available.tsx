import Link from 'next/link';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  TextLink,
} from '@offscreen/design-system';

interface NotAvailableProps {
  /** Left out where the latest passage itself is what is not available. */
  latestHref?: string;
}

/** What the address names cannot be read; no retry is offered, because none can succeed (LW-14). */
export function NotAvailable({ latestHref }: NotAvailableProps) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>This is not available.</EmptyTitle>
        <EmptyDescription>
          The address names something this archive does not hold.
        </EmptyDescription>
      </EmptyHeader>
      {latestHref !== undefined && (
        <TextLink render={<Link href={latestHref} />}>
          Go to the latest passage
        </TextLink>
      )}
    </Empty>
  );
}
