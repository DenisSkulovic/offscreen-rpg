import { lstat, readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import {
  documentAuthoritySchema,
  documentVisibilitySchema,
  logicalDocumentPathSchema,
} from '../shared/document-schema.js';
import { rulePackageReferenceSchema } from '../rules/schema.js';
import {
  markdownTitle,
  stableNamespacedDocumentId,
} from '../shared/markdown-metadata.js';
import {
  preparedStartPackageSchema,
  startPackageDocumentKindSchema,
} from './schema.js';
import { worldPackageReferenceSchema } from '../world/schema.js';

export const maximumStartImportFiles = 512;
export const maximumStartImportFileBytes = 512 * 1024;
export const maximumStartImportBytes = 8 * 1024 * 1024;

const startSourceDocumentSchema = z.strictObject({
  path: logicalDocumentPathSchema,
  kind: startPackageDocumentKindSchema,
  activation: z.enum([
    'initial-canon',
    'private-possibility',
    'executable-obligation',
  ]),
  authority: documentAuthoritySchema,
  visibility: documentVisibilitySchema,
  title: z.string().trim().min(1).max(240).optional(),
  schemaId: z
    .string()
    .regex(/^[a-z0-9.-]+\.v\d+$/)
    .optional(),
});

export const startPackageSourceSchema = z.strictObject({
  format: z.literal('offscreen.start-package-source.v1'),
  startPackageId: z.uuid(),
  authorOperationId: z.uuid(),
  title: z.string().trim().min(1).max(160),
  worlds: z.array(worldPackageReferenceSchema).max(8),
  rules: rulePackageReferenceSchema,
  documents: z
    .array(startSourceDocumentSchema)
    .min(1)
    .max(maximumStartImportFiles),
});

function resolveSourcePath(root: string, path: string) {
  const absolute = resolve(root, ...path.split('/'));
  const fromRoot = relative(root, absolute);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new Error('Start source path escapes its package directory');
  }
  return absolute;
}

export async function prepareStartPackageDirectory(sourceDirectory: string) {
  const root = await realpath(resolve(sourceDirectory));
  const descriptorPath = resolve(root, 'start-package.json');
  const descriptorMetadata = await lstat(descriptorPath);
  if (!descriptorMetadata.isFile() || descriptorMetadata.isSymbolicLink()) {
    throw new Error('Start package descriptor must be a regular file');
  }
  const source = startPackageSourceSchema.parse(
    JSON.parse(await readFile(descriptorPath, 'utf8')),
  );
  if (
    new Set(source.documents.map((document) => document.path)).size !==
    source.documents.length
  ) {
    throw new Error('Start source document paths must be unique');
  }
  if (
    !source.documents.some(
      (document) => document.path.toLowerCase() === 'start.md',
    )
  ) {
    throw new Error('Start package requires START.md');
  }

  let totalBytes = 0;
  const entries = [];
  for (const declared of source.documents) {
    const extension = extname(declared.path).toLowerCase();
    if (extension === '.md' && declared.schemaId) {
      throw new Error(
        `Markdown start document cannot declare schemaId: ${declared.path}`,
      );
    }
    if (extension === '.json' && !declared.schemaId) {
      throw new Error(
        `Structured start document requires schemaId: ${declared.path}`,
      );
    }
    const absolute = resolveSourcePath(root, declared.path);
    const metadata = await lstat(absolute);
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      throw new Error(
        `Start source document must be a regular file: ${declared.path}`,
      );
    }
    if (metadata.size > maximumStartImportFileBytes) {
      throw new Error(
        `Start source document exceeds its size limit: ${declared.path}`,
      );
    }
    totalBytes += metadata.size;
    if (totalBytes > maximumStartImportBytes) {
      throw new Error('Start import exceeds its total size limit');
    }
    const content = new TextDecoder('utf-8', { fatal: true }).decode(
      await readFile(absolute),
    );
    const documentId = stableNamespacedDocumentId(
      'start',
      source.startPackageId,
      declared.path,
    );
    if (declared.schemaId) {
      entries.push({
        documentId,
        revision: 1 as const,
        path: declared.path,
        kind: declared.kind,
        authority: declared.authority,
        visibility: declared.visibility,
        activation: declared.activation,
        schemaId: declared.schemaId,
        data: JSON.parse(content),
      });
    } else {
      const title = declared.title ?? markdownTitle(declared.path, content);
      entries.push({
        documentId,
        revision: 1 as const,
        path: declared.path,
        title,
        body: content,
        kind: declared.kind,
        authority: declared.authority,
        visibility: declared.visibility,
        activation: declared.activation,
      });
    }
  }
  const orientation = entries.find(
    (entry) => entry.path.toLowerCase() === 'start.md',
  );
  if (!orientation) {throw new Error('Start orientation was not imported');}
  const bundle = preparedStartPackageSchema.parse({
    format: 'offscreen.prepared-start-package.v1',
    startPackageId: source.startPackageId,
    title: source.title,
    authorOperationId: source.authorOperationId,
    orientationDocumentId: orientation.documentId,
    worlds: source.worlds,
    rules: source.rules,
    entries: entries.sort((left, right) => left.path.localeCompare(right.path)),
    source,
  });
  return { bundle, source };
}