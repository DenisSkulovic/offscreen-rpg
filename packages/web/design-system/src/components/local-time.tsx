'use client';

import { useSyncExternalStore, type ComponentProps } from 'react';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The server does not know the reader's zone, and the first browser render repeats the server. */
const serverZone = () => null;
/** The zone does not change while a page is open. */
const subscribe = () => () => undefined;

type LocalTimeProps = Omit<ComponentProps<'time'>, 'dateTime' | 'children'> & {
  /** The instant, as ISO 8601 with its offset. */
  iso: string;
  format?: 'date' | 'date-time';
};

/** An instant, in UTC until the page is hydrated and then in the reader's zone (DS-50). */
function LocalTime({ iso, format = 'date-time', ...props }: LocalTimeProps) {
  const zone = useSyncExternalStore(subscribe, browserZone, serverZone);
  const hasTime = format === 'date-time';
  const text = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    // 24 hours: the space before AM and PM differs between Node and browsers, which would break hydration.
    ...(hasTime && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    timeZone: zone ?? 'UTC',
    ...((hasTime || zone === null) && { timeZoneName: 'short' }),
  }).format(new Date(iso));
  return (
    <time data-slot="local-time" dateTime={iso} {...props}>
      {text}
    </time>
  );
}

export { LocalTime };
