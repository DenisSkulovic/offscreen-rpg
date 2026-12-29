'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  FirstRead,
  Loading,
  LocalTime,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { isNotAvailable } from '../refusals';

interface FreezeReadProps<Read> {
  read: UseQueryResult<Read>;
  /** Names what was read, in each message. */
  subject: 'The platform’s freeze' | 'The account’s freeze';
  /** Another read under the same grant was refused, so this one counts as refused too. */
  refused?: boolean;
  /**
   * `current` is false while the state is read again or could not be. `gone`: the read is
   * refused, and only what became of a change may still be said (ADW-62).
   */
  children: (data: Read, current: boolean, gone: boolean) => ReactNode;
}

/** A read of a freeze, in each of its states (ADW-5, ADW-9, ADW-17, ADW-62, ADW-81). */
export function FreezeRead<Read extends { observedAt: string }>({
  read,
  subject,
  refused = false,
  children,
}: FreezeReadProps<Read>) {
  // Refused comes first: after access is withdrawn, nothing read earlier stays on screen.
  if (refused || isNotAvailable(read.error)) {
    return (
      <>
        <p>{subject} is not available.</p>
        {/* In the same place as below, so that a change keeps its state. */}
        {read.data && children(read.data, false, true)}
      </>
    );
  }
  const what = subject.replace('The', 'the');
  if (read.data) {
    return (
      <>
        {read.isError && (
          <>
            <ReadFailure
              title={`${subject} could not be refreshed.`}
              onRetry={read.refetch}
              retrying={read.isFetching}
            />
            <p>
              The state below was read at{' '}
              <LocalTime iso={read.data.observedAt} /> and may be out of date.
            </p>
          </>
        )}
        {children(read.data, !read.isError && !read.isFetching, false)}
      </>
    );
  }
  return (
    <FirstRead
      failed={read.isError}
      title={`${subject} could not be loaded.`}
      onRetry={read.refetch}
      retrying={read.isFetching}
    >
      <Loading label={`Loading ${what}`}>
        <Skeleton className="h-10 w-full" />
      </Loading>
    </FirstRead>
  );
}
