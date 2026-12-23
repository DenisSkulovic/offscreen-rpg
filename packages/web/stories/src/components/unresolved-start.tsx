import Link from 'next/link';
import { Button } from '@offscreen/design-system';
import type { useStart } from '../use-start';
import { TEXT_LINK } from './link.styles';

/** Check again, or send that same start again: it can start only once (STW-25). */
export function UnresolvedStart({
  start,
}: Readonly<{ start: ReturnType<typeof useStart> }>) {
  const { record, sendAgain } = start;
  if (start.sending || !record) {
    return null;
  }
  return (
    <div role="alert" className="space-y-2">
      <p>
        We do not know yet whether your last story started. Check it, or send
        that same start again: it can start only once.
      </p>
      <Button type="button" onClick={sendAgain}>
        Send the same start again
      </Button>
      <Link
        className={TEXT_LINK}
        href={`/stories/starts/${encodeURIComponent(record.clientKey)}`}
      >
        Check status
      </Link>
    </div>
  );
}
