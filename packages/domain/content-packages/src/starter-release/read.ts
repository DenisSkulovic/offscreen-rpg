import { readdir, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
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
  requireInventoryEntry,
  starterReleaseInventorySchema,
  type StarterPin,
} from './inventory.js';

export const maximumStarterDescriptorBytes = 64 * 1024;
export const maximumStarterBodyBytes = 256 * 1024;

export type PinResolution<T> = { status: 'ok'; value: T } | { status: 'stale' };

export interface TemplateSummary {
  key: string;
  version: number;
  digest: string;
  title: string;
  summary: string;
  suggestedProfileKey: string | null;
}

export interface ExperienceSummary {
  key: string;
  version: number;
  digest: string;
  title: string;
  summary: string;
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

export async function readStarterRelease(
  rootDir: string,
): Promise<StarterRelease> {
  const root = await realpath(resolve(rootDir));
  const readBytes = (path: string, limit: number) =>
    readSourceFile(root, path, limit);

  const inventory = starterReleaseInventorySchema.parse(
    parseJson(
      await readBytes('releases.json', maximumStarterDescriptorBytes),
      'releases.json',
    ),
  );

  const catalogue = templateCatalogueSchema.parse(
    parseJson(
      await readBytes(
        'templates/templates.json',
        maximumStarterDescriptorBytes,
      ),
      'templates/templates.json',
    ),
  );
  const templateFiles = new Map<string, Uint8Array>();
  for (const entry of catalogue.templates) {
    templateFiles.set(
      entry.file,
      await readBytes(`templates/${entry.file}`, maximumStarterBodyBytes),
    );
  }
  const templates = validateTemplates(catalogue, templateFiles);
  const templateListed = new Map<string, boolean>();
  for (const template of templates) {
    templateListed.set(
      template.key,
      requireInventoryEntry(inventory, 'template', template),
    );
  }

  const experienceDirectories = (
    await readdir(resolve(root, 'experiences'), { withFileTypes: true })
  )
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort();
  const experiences: PreparedNarrativeStart[] = [];
  const experienceListed = new Map<string, boolean>();
  for (const directory of experienceDirectories) {
    const base = `experiences/${directory}`;
    const descriptor = experienceDescriptorSchema.parse(
      parseJson(
        await readBytes(
          `${base}/experience.json`,
          maximumStarterDescriptorBytes,
        ),
        `${base}/experience.json`,
      ),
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
    experienceListed.set(
      prepared.key,
      requireInventoryEntry(inventory, 'experience', prepared),
    );
    experiences.push(prepared);
  }

  const listedTemplates = templates.filter((t) => templateListed.get(t.key));
  const listedExperiences = experiences.filter((e) =>
    experienceListed.get(e.key),
  );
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
  }));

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
