import { isUtf8 } from 'node:buffer';

/** The text of an answer that may be recorded: UTF-8, a stream that ended whole and holds no error (MOD-203). */
export function findRecordableText(body: Uint8Array): string | undefined {
  if (!isUtf8(body)) {
    return undefined;
  }
  const text = Buffer.from(body).toString('utf8');
  const events = toEvents(text);
  return endsWhole(events) && !events.some(isError) ? text : undefined;
}

/** Server-sent events: a blank line ends one, so what follows the last blank line is no event yet. */
function toEvents(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n\n')
    .map((event) => event.split('\n'));
}

/** An event's `data:` lines together are its data. */
function joinData(lines: readonly string[]): string {
  return lines
    .filter((line) => line.startsWith('data:'))
    .map(stripDataField)
    .join('\n');
}

function stripDataField(line: string): string {
  return line.replace(/^data: ?/, '');
}

/** The stream's own closing event: a body that was cut off, or is no event stream, has none. */
function endsWhole(events: readonly string[][]): boolean {
  return events.slice(0, -1).some((lines) => joinData(lines) === '[DONE]');
}

/** An event named `error`, or an `error` object in an event's data or on any one line. */
function isError(lines: readonly string[]): boolean {
  return (
    lines.some((line) => /^event: ?error$/.test(line)) ||
    [...lines.map(stripDataField), joinData(lines)].some(holdsErrorMember)
  );
}

function holdsErrorMember(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return (
      typeof value === 'object' &&
      value !== null &&
      'error' in value &&
      value.error !== null
    );
  } catch {
    // `[DONE]`, a field name, or a piece of an event: no object.
    return false;
  }
}
