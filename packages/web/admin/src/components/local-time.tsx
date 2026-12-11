/** An instant the server reported, in the reader's local date, time and time zone. */
export function LocalTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso}>
      {new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'long',
      })}
    </time>
  );
}
