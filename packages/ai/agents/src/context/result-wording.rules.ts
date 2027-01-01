// Every sentence a turn writes inside a result (AGT-17, AGT-96). Workflow-safe: types only from `ai`.
import type { JSONValue } from 'ai';

const CORRECTIONS = [
  [
    'invalid-input',
    "The input does not fit the tool's schema; correct what the detail names and call again.",
  ],
  ['input-too-large', 'The input is too large; send less in one call.'],
  [
    'unknown-tool',
    'There is no such tool; call one of the tools you were given.',
  ],
  [
    'tool-not-offered',
    'None of these calls ran; call only the tools that the detail names.',
  ],
  [
    'too-many-calls',
    'None of these calls ran; send fewer in one reply and the rest in a later one.',
  ],
  [
    'tool-limit',
    'None of these calls ran; make fewer calls and finish the work.',
  ],
  [
    'not-applied',
    'Nothing was changed; correct what the detail names and call again.',
  ],
  [
    'invalid-pattern',
    'Nothing was searched; give a shorter, valid regular expression.',
  ],
  [
    'file-not-found',
    'No file has that path; list the files and use one of theirs.',
  ],
  [
    'directory-not-found',
    'No directory has that path; list the files and use one of theirs.',
  ],
  [
    'file-exists',
    'A file already has that path; edit it, or choose another path.',
  ],
  ['is-directory', 'That path is a directory; name a file.'],
  ['not-directory', 'That path is a file; name a directory.'],
  [
    'directory-not-empty',
    'The directory still holds files; remove them first.',
  ],
  ['read-required', 'Read the file first, then repeat the change.'],
  [
    'stale-file',
    'The file changed since it was read; read it again, then repeat the change.',
  ],
  ['read-only', 'This cannot be changed; leave it as it is.'],
] as const;

/** A code that Agents gives with a sentence; what gives one is typed by it, so none goes without (AGT-202). */
export type CorrectionCode = (typeof CORRECTIONS)[number][0];

/** AGT-96: what to do about each refusal Agents itself gives. */
export const WHAT_TO_DO: ReadonlyMap<string, string> = new Map(CORRECTIONS);

/** AGT-17, AGT-184: what stands in place of an output that is too large. */
export function tooLargeNote({
  bytes,
  allowed,
  changed,
}: Readonly<{ bytes: number; allowed: number; changed: boolean }>): JSONValue {
  const sizes = `it is ${String(bytes)} bytes, and at most ${String(allowed)} can be shown`;
  return {
    code: 'result-too-large',
    detail: changed
      ? `The change was made, and only its result is not shown: ${sizes}. Do not repeat the call.`
      : `The result is not shown: ${sizes}. Ask for less in one call.`,
  };
}
