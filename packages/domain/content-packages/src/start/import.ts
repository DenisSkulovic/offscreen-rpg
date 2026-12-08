import { realpath } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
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
import { readSourceFile } from '../shared/source-files.js';
import {
  preparedStartPackageSchema,
  startPackageDocumentKindSchema,
} from './schema.js';
import { worldPackageReferenceSchema } from '../world/schema.js';

export const maximumStartImportFiles = 512;
export const maximumStartImportFileBytes = 512 * 1024;
export const maximumStartImportBytes = 8 * 1024 * 1024;
const maximumStartPackageDescriptorBytes = 4 * 1024 * 1024;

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

export async function prepareStartPackageDirectory(sourceDirectory: string) {
  const root = await realpath(resolve(sourceDirectory));
  const descriptorBytes = await readSourceFile(
    root,
    'start-package.json',
    maximumStartPackageDescriptorBytes,
  );
  const source = startPackageSourceSchema.parse(
    JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        descriptorBytes,
      ),
    ),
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
    const remainingBytes = maximumStartImportBytes - totalBytes;
    const perFileLimit = Math.min(maximumStartImportFileBytes, remainingBytes);
    const bytes = await readSourceFile(root, declared.path, perFileLimit);
    totalBytes += bytes.length;
    if (totalBytes > maximumStartImportBytes) {
      throw new Error('Start import exceeds its total size limit');
    }
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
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
  if (!orientation) {
    throw new Error('Start orientation was not imported');
  }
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
