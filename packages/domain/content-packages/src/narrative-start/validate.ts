import { createHash } from 'node:crypto';
import {
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  experienceDescriptorSchema,
  type ExperienceDescriptor,
  type InventionDomain,
  type InventionLevel,
} from './schema.js';

export interface PreparedNarrativeDocument {
  path: string;
  title: string;
  text: string;
  bytes: number;
  sha256: string;
}

export interface PreparedNarrativeStart {
  key: string;
  version: number;
  title: string;
  summary: string;
  start: { text: string; bytes: number; sha256: string };
  documents: PreparedNarrativeDocument[];
  opening: {
    passage: string;
    bytes: number;
    sha256: string;
    offeredIntentions: { label: string; text: string }[];
  };
  inventionMaximum: Record<InventionDomain, InventionLevel>;
  recommendedInvention: Record<InventionDomain, InventionLevel>;
  inventionPreset: string;
  locks: string[];
  recommendedProfile: { key: string; sourceSequence: number; digest: string };
  digest: string;
}

const lockPattern =
  /^invention\.(characters|places|groups|worldElements|history)$/;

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

export function narrativeStartDigest(
  prepared: Omit<PreparedNarrativeStart, 'digest'>,
): string {
  const levels = (record: Record<InventionDomain, InventionLevel>) =>
    INVENTION_DOMAINS.map((domain) => record[domain]);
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
    levels(prepared.inventionMaximum),
    levels(prepared.recommendedInvention),
    prepared.inventionPreset,
    [...prepared.locks].sort(),
    [
      prepared.recommendedProfile.key,
      prepared.recommendedProfile.sourceSequence,
      prepared.recommendedProfile.digest,
    ],
  ];
  return createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
}

export function validateNarrativeStart(
  descriptorInput: unknown,
  files: Map<string, Uint8Array>,
): PreparedNarrativeStart {
  const descriptor: ExperienceDescriptor =
    experienceDescriptorSchema.parse(descriptorInput);

  for (const domain of INVENTION_DOMAINS) {
    if (
      INVENTION_LEVELS.indexOf(descriptor.recommendedInvention[domain]) >
      INVENTION_LEVELS.indexOf(descriptor.inventionMaximum[domain])
    ) {
      throw new Error(
        `Recommended invention exceeds the maximum for ${domain}`,
      );
    }
  }
  for (const lock of descriptor.locks) {
    if (!lockPattern.test(lock)) {
      throw new Error(`Unsupported narrative-start lock: ${lock}`);
    }
  }

  const start = readText(files, descriptor.start);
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
    recommendedProfile: { ...descriptor.recommendedProfile },
  };
  return { ...withoutDigest, digest: narrativeStartDigest(withoutDigest) };
}
