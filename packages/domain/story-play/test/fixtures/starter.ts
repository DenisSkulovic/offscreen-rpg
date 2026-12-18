// The reviewed starter release, and altered held values for the integrity cases.
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  readStarterRelease,
  type PreparedNarrativeStart,
  type StarterPin,
  type StarterRelease,
} from '@offscreen/content-packages';
import { z } from 'zod';

// build/test/fixtures -> test -> build -> story-play -> domain -> packages -> repository root.
export const REPO_ROOT = resolve(__dirname, '../../../../../..');
export const STARTER_DIR = join(REPO_ROOT, 'content/starter');
export const BELL_DIR = join(STARTER_DIR, 'experiences/bell-beneath-the-tide');

export const bellText = (file: string): string =>
  readFileSync(join(BELL_DIR, file), 'utf8');

export async function bell(): Promise<{
  release: StarterRelease;
  pin: StarterPin;
}> {
  const release = await readStarterRelease(STARTER_DIR);
  const [summary] = release.listExperiences();
  if (!summary) {
    throw new Error('no listed experience');
  }
  const { key, version, digest } = summary;
  return { release, pin: { key, version, digest } };
}

const inventorySchema = z.looseObject({
  entries: z.array(z.looseObject({ kind: z.string(), listed: z.boolean() })),
});

/** The reviewed tree with its experience delisted in the inventory. */
export async function delistedRelease(): Promise<StarterRelease> {
  const dir = mkdtempSync(join(tmpdir(), 'starter-'));
  try {
    cpSync(STARTER_DIR, dir, { recursive: true });
    const file = join(dir, 'releases.json');
    const inventory = inventorySchema.parse(
      JSON.parse(readFileSync(file, 'utf8')),
    );
    for (const entry of inventory.entries) {
      if (entry.kind === 'experience') {
        entry.listed = false;
      }
    }
    writeFileSync(file, JSON.stringify(inventory));
    return await readStarterRelease(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Writable<T> = T extends readonly (infer E)[]
  ? Writable<E>[]
  : T extends object
    ? { -readonly [K in keyof T]: Writable<T[K]> }
    : T;

/** A writable copy of a held experience, which a test may tamper with. */
export type HeldCopy = Writable<PreparedNarrativeStart>;

/** A release that resolves the pin to a copy of the held value altered by `alter`. */
export function altered(
  release: StarterRelease,
  pin: StarterPin,
  alter: (held: HeldCopy) => void,
): StarterRelease {
  const found = release.resolveExperience(pin);
  if (found.status !== 'ok') {
    throw new Error('stale pin');
  }
  const held = found.value;
  const value: HeldCopy = {
    ...held,
    start: { ...held.start },
    documents: held.documents.map((document) => ({ ...document })),
    opening: {
      ...held.opening,
      offeredIntentions: held.opening.offeredIntentions.map((intention) => ({
        ...intention,
      })),
    },
    inventionMaximum: { ...held.inventionMaximum },
    recommendedInvention: { ...held.recommendedInvention },
    locks: [...held.locks],
    recommendedProfile: { ...held.recommendedProfile },
  };
  alter(value);
  return {
    ...release,
    resolveExperience: () => ({ status: 'ok' as const, value }),
  };
}

/** Each changes only text; the byte metadata and release digest stay as reviewed. */
export const TAMPERED_TEXT: readonly [string, (held: HeldCopy) => void][] = [
  ['opening passage', (h) => void (h.opening.passage += ' ')],
  ['START.md', (h) => void (h.start.text += ' ')],
  [
    'supporting document',
    (h) => {
      const doc = h.documents[1];
      if (!doc) {
        throw new Error('expected supporting document at index 1');
      }
      doc.text += ' ';
    },
  ],
];
