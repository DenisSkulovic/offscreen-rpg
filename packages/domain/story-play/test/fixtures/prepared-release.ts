// WVW-09 T01: a fixture authored release for Scenario B. Production byte verification against a
// published release belongs to SCP construction; tests pass this value to `publishPreparedOpening`.
import { createHash } from 'node:crypto';

export interface ReleaseDocument {
  readonly path: string;
  readonly title: string;
  readonly text: string;
}

export interface PreparedRelease {
  readonly key: string;
  readonly version: string;
  readonly digest: string;
  readonly passage: ReleaseDocument; // pending WVW-08 T04: the exact release passage shape
  readonly documents: readonly ReleaseDocument[];
  readonly offeredIntentions: readonly { label: string; intent: string }[];
}

export const THREE_INTENTIONS = [
  { label: 'Open the door', intent: 'Open the door and step inside.' },
  { label: 'Wait', intent: 'Wait quietly at the threshold.' },
  { label: 'Turn back', intent: 'Turn back toward the road.' },
] as const;

const digestOf = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** A release with three offered intentions; `over` replaces fields (an invalid release for the negatives). */
export function preparedRelease(
  over: Partial<PreparedRelease> = {},
): PreparedRelease {
  const passage: ReleaseDocument = {
    path: '/story/passages/opening.md',
    title: 'The opening',
    text: 'The door stood ajar. Rain ticked on the sill.',
  };
  const documents: ReleaseDocument[] = [
    {
      path: '/story/places/threshold.md',
      title: 'The threshold',
      text: 'A worn stone step.',
    },
  ];
  const body = {
    key: 'fixture-opening',
    version: '1.0.0',
    passage,
    documents,
    offeredIntentions: THREE_INTENTIONS.map((i) => ({ ...i })),
  };
  return { ...body, digest: digestOf(body), ...over };
}
