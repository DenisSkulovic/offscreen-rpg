import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readSourceFile } from '../shared/source-files.js';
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
} from './inventory.js';

const maximumStarterDescriptorBytes = 64 * 1024;
const maximumStarterBodyBytes = 256 * 1024;

export interface TemplateSummary {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
  readonly title: string;
  readonly summary: string;
  readonly suggestedProfileKey: string | null;
}

export interface StarterRelease {
  listTemplates(): readonly TemplateSummary[];
  getTemplate(key: string): PreparedTemplate | undefined;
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

export async function readStarterRelease(
  rootDir: string,
): Promise<StarterRelease> {
  const root = await realpath(resolve(rootDir));
  const readBytes = (path: string, limit: number) =>
    readSourceFile(root, path, limit);
  const readJson = async (path: string) =>
    parseJson(await readBytes(path, maximumStarterDescriptorBytes), path);

  const inventory = starterReleaseInventorySchema.parse(
    await readJson('releases.json'),
  );
  const matched = new Set<string>();
  const listedTemplates: PreparedTemplate[] = [];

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

  requireListedItems(inventory, matched);

  const templateSummaries = listedTemplates.map<TemplateSummary>((t) => ({
    key: t.key,
    version: t.version,
    digest: t.digest,
    title: t.title,
    summary: t.summary,
    suggestedProfileKey: t.suggestedProfileKey,
  }));
  deepFreeze([listedTemplates, templateSummaries]);

  return Object.freeze({
    listTemplates: () => templateSummaries,
    getTemplate: (key: string) => listedTemplates.find((t) => t.key === key),
  });
}
