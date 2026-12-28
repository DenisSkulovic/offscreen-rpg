'use client';

import Link from 'next/link';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  askBeforeLeaving,
  Button,
  TextLink,
} from '@offscreen/design-system';
import { launchStatusHref } from '../address';
import { useOnline } from '../hooks/use-online';
import type { StartRecord } from '../start.types';

interface UnresolvedStartProps {
  record: StartRecord;
  /** `pending` while this same start is being sent again. */
  status: 'idle' | 'pending';
  onSendAgain: () => void;
}

/** Check it, or send that same start again: it can start only once (STW-25). */
export function UnresolvedStart({
  record,
  status,
  onSendAgain,
}: UnresolvedStartProps) {
  const online = useOnline();
  return (
    <Alert role="alert">
      <AlertTitle>
        We do not know yet whether your last story started.
      </AlertTitle>
      <AlertDescription>
        Check it, or send that same start again: it can start only once.
      </AlertDescription>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button
          size="touch"
          pending={status === 'pending'}
          disabled={!online}
          onClick={onSendAgain}
        >
          Send the same start again
        </Button>
        <TextLink
          render={
            <Link
              href={launchStatusHref(record.clientKey)}
              onNavigate={askBeforeLeaving}
            />
          }
        >
          Check status
        </TextLink>
      </div>
    </Alert>
  );
}
