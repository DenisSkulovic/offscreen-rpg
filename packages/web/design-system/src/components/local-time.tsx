'use client';

import { useSyncExternalStore, type ComponentProps } from 'react';

/** Nothing to follow: a page is hydrated once, and its zone does not change while it is open. */
const subscribe = () => () => undefined;

type LocalTimeProps = Omit<ComponentProps<'time'>, 'dateTime' | 'children'> & {
  /** A valid instant, as ISO 8601 with its offset. */
  iso: string;
  format?: 'date' | 'date-time';
};

/** An instant, in UTC until the page is hydrated and then in the reader's zone (DS-50, DS-63). */
function LocalTime({ iso, format = 'date-time', ...props }: LocalTimeProps) {
  // The server does not know the reader's zone, and the first browser render repeats the server.
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const hasTime = format === 'date-time';
  const text = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    // 24 hours: the space before AM and PM differs between Node and browsers, which would break hydration.
    ...(hasTime && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    timeZone: hydrated ? undefined : 'UTC',
    ...((hasTime || !hydrated) && { timeZoneName: 'short' }),
  }).format(new Date(iso));
  return (
    <time data-slot="local-time" dateTime={iso} {...props}>
      {text}
    </time>
  );
}

export { LocalTime };
