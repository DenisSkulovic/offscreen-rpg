import { lstat, opendir, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Invention, InventionPreset } from '@offscreen/stories/schemas';
import { readSourceFile } from '../shared/source-files.js';
import { experienceDescriptorSchema } from '../narrative-start/schema.js';
import {
  validateNarrativeStart,
  type PreparedNarrativeStart,
} from '../narrative-start/validate.js';
import { templateCatalogueSchema } from '../starter-templates/schema.js';
import {
  validateTemplates,
  type PreparedTemplate,
} from '../starter-templates/validate.js';
import {
  inventoryIdentity,
  requireInventoryEntry,
  requireListedItems,
  starterReleaseInventorySchema,
  type StarterPin,
} from './inventory.js';

const maximumStarterDescriptorBytes = 64 * 1024;
const maximumStarterBodyBytes = 256 * 1024;
/** Every file a release reads, together. */
const maximumStarterReleaseBytes = 32 * 1024 * 1024;
const maximumStarterExperiences = 64;

export type PinResolution<T> =
  { readonly status: 'ok'; readonly value: T } | { readonly status: 'stale' };

export interface TemplateSummary {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
  readonly title: string;
  readonly summary: string;
  readonly suggestedProfileKey: string | null;
}

export interface ExperienceSummary {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
  readonly title: string;
  readonly summary: string;
  readonly adjustments: readonly string[];
  readonly recommendedInvention: Readonly<Invention>;
  readonly inventionMaximum: Readonly<Invention>;
  readonly locks: readonly string[];
  readonly inventionPreset: InventionPreset;
}

export interface StarterRelease {
  listTemplates(): readonly TemplateSummary[];
  getTemplate(key: string): PreparedTemplate | undefined;
  resolveTemplate(pin: StarterPin): PinResolution<PreparedTemplate>;
  listExperiences(): readonly ExperienceSummary[];
  resolveExperience(pin: StarterPin): PinResolution<PreparedNarrativeStart>;
}

function parseJson(bytes: Uint8Array, label: string): unknown {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error(`${label} is not valid UTF-8`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function pinMatches(item: StarterPin, pin: StarterPin): boolean {
  return (
    item.key === pin.key &&
    item.version === pin.version &&
    item.digest === pin.digest
  );
}

/** Freezes plain prepared data and everything it holds. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

/** Experience directory names, sorted, refusing more than the release may hold. */
async function experienceDirectories(root: string): Promise<string[]> {
  const path = resolve(root, 'experiences');
  const metadata = await lstat(path).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error('Starter release has no experiences directory');
    }
    throw error;
  });
  if (!metadata.isDirectory()) {
    throw new Error('Starter release experiences must be a real directory');
  }
  const names: string[] = [];
  for await (const entry of await opendir(path)) {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      if (names.length === maximumStarterExperiences) {
        throw new Error(
          `Starter release has more than ${String(maximumStarterExperiences)} experiences`,
        );
      }
      names.push(entry.name);
    }
  }
  return names.sort();
}

export async function readStarterRelease(
  rootDir: string,
): Promise<StarterRelease> {
  const root = await realpath(resolve(rootDir));
  let remainingBytes = maximumStarterReleaseBytes;
  const readBytes = async (path: string, limit: number) => {
    const bytes = await readSourceFile(
      root,
      path,
      Math.min(limit, remainingBytes),
    );
    remainingBytes -= bytes.byteLength;
    return bytes;
  };
  const readJson = async (path: string) =>
    parseJson(await readBytes(path, maximumStarterDescriptorBytes), path);

  const inventory = starterReleaseInventorySchema.parse(
    await readJson('releases.json'),
  );
  const matched = new Set<string>();
  const listedTemplates: PreparedTemplate[] = [];
  const listedExperiences: PreparedNarrativeStart[] = [];

  const catalogue = templateCatalogueSchema.parse(
    await readJson('templates/templates.json'),
  );
  const templateFiles = new Map<string, Uint8Array>();
  for (const entry of catalogue.templates) {
    templateFiles.set(
      entry.file,
      await readBytes(`templates/${entry.file}`, maximumStarterBodyBytes),
    );
  }
  for (const template of validateTemplates(catalogue, templateFiles)) {
    matched.add(inventoryIdentity('template', template));
    if (requireInventoryEntry(inventory, 'template', template)) {
      listedTemplates.push(template);
    }
  }

  for (const directory of await experienceDirectories(root)) {
    const base = `experiences/${directory}`;
    const descriptor = experienceDescriptorSchema.parse(
      await readJson(`${base}/experience.json`),
    );
    if (descriptor.key !== directory) {
      throw new Error(
        `Experience key ${descriptor.key} must match its directory ${directory}`,
      );
    }
    const files = new Map<string, Uint8Array>();
    for (const path of [
      descriptor.start,
      ...descriptor.documents.map((document) => document.path),
      descriptor.opening.file,
    ]) {
      files.set(
        path,
        await readBytes(`${base}/${path}`, maximumStarterBodyBytes),
      );
    }
    const prepared = validateNarrativeStart(descriptor, files);
    matched.add(inventoryIdentity('experience', prepared));
    if (requireInventoryEntry(inventory, 'experience', prepared)) {
      listedExperiences.push(prepared);
    }
  }
  requireListedItems(inventory, matched);

  const templateSummaries = listedTemplates.map<TemplateSummary>((t) => ({
    key: t.key,
    version: t.version,
    digest: t.digest,
    title: t.title,
    summary: t.summary,
    suggestedProfileKey: t.suggestedProfileKey,
  }));
  const experienceSummaries = listedExperiences.map<ExperienceSummary>((e) => ({
    key: e.key,
    version: e.version,
    digest: e.digest,
    title: e.title,
    summary: e.summary,
    adjustments: e.adjustments,
    recommendedInvention: e.recommendedInvention,
    inventionMaximum: e.inventionMaximum,
    locks: e.locks,
    inventionPreset: e.inventionPreset,
  }));
  deepFreeze([
    listedTemplates,
    listedExperiences,
    templateSummaries,
    experienceSummaries,
  ]);

  return Object.freeze({
    listTemplates: () => templateSummaries,
    getTemplate: (key: string) => listedTemplates.find((t) => t.key === key),
    resolveTemplate(pin: StarterPin): PinResolution<PreparedTemplate> {
      const found = listedTemplates.find((t) => pinMatches(t, pin));
      return found ? { status: 'ok', value: found } : { status: 'stale' };
    },
    listExperiences: () => experienceSummaries,
    resolveExperience(pin: StarterPin): PinResolution<PreparedNarrativeStart> {
      const found = listedExperiences.find((e) => pinMatches(e, pin));
      return found ? { status: 'ok', value: found } : { status: 'stale' };
    },
  });
}
