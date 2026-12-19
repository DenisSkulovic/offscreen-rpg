import { createHash } from 'node:crypto';
import {
  INVENTION_DOMAINS,
  STORY_LIMITS,
  expandPreset,
  rank,
  type Invention,
  type InventionPreset,
} from '@offscreen/stories/schemas';
import type { ExperienceDescriptor } from './schema.js';

export interface PreparedNarrativeDocument {
  readonly path: string;
  readonly title: string;
  readonly text: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface PreparedNarrativeStart {
  readonly key: string;
  readonly version: number;
  readonly title: string;
  readonly summary: string;
  readonly start: {
    readonly text: string;
    readonly bytes: number;
    readonly sha256: string;
  };
  readonly documents: readonly PreparedNarrativeDocument[];
  readonly opening: {
    readonly passage: string;
    readonly bytes: number;
    readonly sha256: string;
    readonly offeredIntentions: readonly {
      readonly label: string;
      readonly text: string;
    }[];
  };
  readonly inventionMaximum: Readonly<Invention>;
  readonly recommendedInvention: Readonly<Invention>;
  readonly inventionPreset: InventionPreset;
  readonly locks: readonly string[];
  readonly adjustments: readonly string[];
  readonly recommendedProfile: {
    readonly key: string;
    readonly sourceSequence: number;
    readonly digest: string;
  };
  readonly digest: string;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function readText(files: Map<string, Uint8Array>, path: string) {
  const bytes = files.get(path);
  if (!bytes) {
    throw new Error(`Narrative-start file is missing: ${path}`);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error(`Narrative-start file is not valid UTF-8: ${path}`);
  }
  if (text.includes('\u0000')) {
    throw new Error(`Narrative-start file contains NUL: ${path}`);
  }
  if (text.includes('\r')) {
    throw new Error(`Narrative-start file must use LF line endings: ${path}`);
  }
  if (text.trim() === '') {
    throw new Error(`Narrative-start file is blank: ${path}`);
  }
  return { text, bytes: bytes.byteLength, sha256: sha256Hex(bytes) };
}

/** The v1 serialization fixes this domain order; it does not follow Stories' constant. */
function v1Levels(record: Readonly<Invention>) {
  return [
    record.characters,
    record.places,
    record.groups,
    record.worldElements,
    record.history,
  ];
}

export function narrativeStartDigest(
  prepared: Omit<PreparedNarrativeStart, 'digest'>,
): string {
  const tuple = [
    'offscreen-narrative-start-v1',
    prepared.key,
    prepared.version,
    prepared.title,
    prepared.summary,
    [prepared.start.bytes, prepared.start.sha256],
    prepared.documents.map((document) => [
      document.path,
      document.title,
      document.bytes,
      document.sha256,
    ]),
    [prepared.opening.bytes, prepared.opening.sha256],
    prepared.opening.offeredIntentions.map((intention) => [
      intention.label,
      intention.text,
    ]),
    v1Levels(prepared.inventionMaximum),
    v1Levels(prepared.recommendedInvention),
    prepared.inventionPreset,
    [...prepared.locks].sort(),
    [
      prepared.recommendedProfile.key,
      prepared.recommendedProfile.sourceSequence,
      prepared.recommendedProfile.digest,
    ],
    [...prepared.adjustments].sort(),
  ];
  return createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
}

/** Refuses invention settings Stories would refuse for this release. */
function checkInvention(descriptor: ExperienceDescriptor) {
  const { inventionMaximum, recommendedInvention, inventionPreset } =
    descriptor;
  for (const domain of INVENTION_DOMAINS) {
    if (rank(recommendedInvention[domain]) > rank(inventionMaximum[domain])) {
      throw new Error(
        `Recommended invention exceeds the maximum for ${domain}`,
      );
    }
  }
  const expanded = expandPreset(inventionPreset, inventionMaximum);
  if (
    expanded &&
    INVENTION_DOMAINS.some(
      (domain) => expanded[domain] !== recommendedInvention[domain],
    )
  ) {
    throw new Error(
      `Recommended invention differs from preset ${inventionPreset}`,
    );
  }
}

export function validateNarrativeStart(
  descriptor: ExperienceDescriptor,
  files: Map<string, Uint8Array>,
): PreparedNarrativeStart {
  checkInvention(descriptor);

  const start = readText(files, descriptor.start);
  if (start.text.length > STORY_LIMITS.directionUnits) {
    throw new Error(
      `START.md exceeds ${String(STORY_LIMITS.directionUnits)} UTF-16 units`,
    );
  }
  const documents = descriptor.documents.map((declared) => {
    const read = readText(files, declared.path);
    return {
      path: declared.path,
      title: declared.title,
      text: read.text,
      bytes: read.bytes,
      sha256: read.sha256,
    };
  });
  const opening = readText(files, descriptor.opening.file);

  const withoutDigest = {
    key: descriptor.key,
    version: descriptor.version,
    title: descriptor.title,
    summary: descriptor.summary,
    start,
    documents,
    opening: {
      passage: opening.text,
      bytes: opening.bytes,
      sha256: opening.sha256,
      offeredIntentions: descriptor.opening.offeredIntentions.map(
        ({ label, text }) => ({ label, text }),
      ),
    },
    inventionMaximum: { ...descriptor.inventionMaximum },
    recommendedInvention: { ...descriptor.recommendedInvention },
    inventionPreset: descriptor.inventionPreset,
    locks: [...descriptor.locks],
    adjustments: [...descriptor.adjustments],
    recommendedProfile: { ...descriptor.recommendedProfile },
  };
  return { ...withoutDigest, digest: narrativeStartDigest(withoutDigest) };
}
