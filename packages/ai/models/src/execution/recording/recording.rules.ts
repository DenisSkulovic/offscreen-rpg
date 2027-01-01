import { isUtf8 } from 'node:buffer';

/** The text of an answer that may be recorded: UTF-8 in which no data line holds an `error` object (MOD-203). */
export function findRecordableText(body: Uint8Array): string | undefined {
  if (!isUtf8(body)) {
    return undefined;
  }
  const text = Buffer.from(body).toString('utf8');
  return holdsError(text) ? undefined : text;
}

/** Server-sent events: a blank line ends an event, and its `data:` lines together are its data. */
function holdsError(text: string): boolean {
  const events = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n\n');
  return events.some((event) => {
    const lines = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length));
    return [...lines, lines.join('\n')].some(isErrorData);
  });
}

function isErrorData(data: string): boolean {
  try {
    const value: unknown = JSON.parse(data);
    return (
      typeof value === 'object' &&
      value !== null &&
      'error' in value &&
      value.error !== null
    );
  } catch {
    // `[DONE]`, or a piece of an event: no object.
    return false;
  }
}
