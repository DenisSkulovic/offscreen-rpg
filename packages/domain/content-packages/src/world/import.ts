import { readdir, realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import {
  documentAuthoritySchema,
  documentVisibilitySchema,
  logicalDocumentPathSchema,
} from '../shared/document-schema.js';
import {
  markdownSections,
  markdownTitle,
  stableNamespacedDocumentId,
} from '../shared/markdown-metadata.js';
import { readSourceFile } from '../shared/source-files.js';
import {
  preparedWorldPackageSchema,
  worldPackageDocumentKindSchema,
} from './schema.js';

export const maximumWorldImportFiles = 256;
export const maximumWorldImportFileBytes = 512 * 1024;
export const maximumWorldImportBytes = 8 * 1024 * 1024;

const worldImportFileSchema = z.strictObject({
  path: z.string().min(1).max(320),
  content: z.string(),
  title: z.string().trim().min(1).max(240).optional(),
  kind: worldPackageDocumentKindSchema.optional(),
  authority: documentAuthoritySchema.optional(),
  visibility: documentVisibilitySchema.optional(),
});

export const worldPackageImportSchema = z.strictObject({
  worldId: z.uuid(),
  operationId: z.uuid(),
  title: z.string().trim().min(1).max(160),
  files: z.array(worldImportFileSchema).min(1).max(maximumWorldImportFiles),
});

function normalizeImportPath(path: string) {
  if (path.includes('\\')) {
    throw new Error('World import paths use forward slashes');
  }
  const extension = extname(path).toLowerCase();
  const normalized = extension === '.txt' ? `${path.slice(0, -4)}.md` : path;
  if (!normalized.toLowerCase().endsWith('.md')) {
    throw new Error('World import currently supports Markdown and text files');
  }
  return logicalDocumentPathSchema.parse(normalized);
}

export async function prepareWorldPackage(
  input: z.input<typeof worldPackageImportSchema>,
) {
  const request = worldPackageImportSchema.parse(input);
  const normalized = request.files.map((file) => ({
    ...file,
    path: normalizeImportPath(file.path),
  }));
  if (new Set(normalized.map((file) => file.path)).size !== normalized.length) {
    throw new Error('World import paths must be unique after normalization');
  }
  const sourceBytes = normalized.map((file) =>
    Buffer.byteLength(file.content, 'utf8'),
  );
  if (sourceBytes.some((bytes) => bytes > maximumWorldImportFileBytes)) {
    throw new Error('A world import file exceeds its size limit');
  }
  if (
    sourceBytes.reduce((total, bytes) => total + bytes, 0) >
    maximumWorldImportBytes
  ) {
    throw new Error('World import exceeds its total size limit');
  }
  const orientationIndex = normalized.findIndex(
    (file) => file.path.toLowerCase() === 'world.md',
  );
  if (orientationIndex < 0) {
    throw new Error('World import requires WORLD.md');
  }

  const entries = [];
  for (const [index, file] of normalized.entries()) {
    const orientation = index === orientationIndex;
    if (orientation && file.kind && file.kind !== 'orientation') {
      throw new Error('WORLD.md must be an orientation document');
    }
    const documentId = stableNamespacedDocumentId(
      'world',
      request.worldId,
      file.path,
    );
    const kind = orientation ? ('orientation' as const) : (file.kind ?? 'lore');
    const authority = file.authority ?? 'canon';
    const visibility = file.visibility ?? 'player-known';
    const title = file.title ?? markdownTitle(file.path, file.content);
    if (title.length < 1 || title.length > 240) {
      throw new Error('World document title exceeds its size limit');
    }
    if (file.content.length > 512 * 1024) {
      throw new Error('World document body exceeds its size limit');
    }
    entries.push({
      documentId,
      revision: 1 as const,
      path: file.path,
      title,
      body: file.content,
      kind,
      authority,
      visibility,
      sourceBytes: sourceBytes[index] ?? 0,
      sections: markdownSections(file.content),
    });
  }
  const orientation = entries[orientationIndex];
  if (!orientation) {
    throw new Error('World orientation was not imported');
  }
  const bundle = preparedWorldPackageSchema.parse({
    format: 'offscreen.prepared-world-package.v1',
    worldId: request.worldId,
    title: request.title,
    authorOperationId: request.operationId,
    orientationDocumentId: orientation.documentId,
    entries: entries.sort((left, right) => left.path.localeCompare(right.path)),
  });
  return { bundle };
}

function assertWithinRoot(root: string, candidate: string) {
  const path = relative(root, candidate);
  if (path.startsWith('..') || isAbsolute(path)) {
    throw new Error('World import path escapes its source directory');
  }
}

export async function readWorldImportDirectory(sourceDirectory: string) {
  const root = await realpath(resolve(sourceDirectory));
  const files: Array<{ path: string; content: string }> = [];
  const ignoredPaths: string[] = [];
  let totalBytes = 0;

  async function visit(directory: string) {
    assertWithinRoot(root, await realpath(directory));
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = resolve(directory, entry.name);
      const relativePath = relative(root, absolute).replaceAll('\\', '/');
      if (entry.name.startsWith('.')) {
        ignoredPaths.push(relativePath);
        continue;
      }
      if (entry.isSymbolicLink()) {
        throw new Error(`World import rejects symbolic link: ${relativePath}`);
      }
      if (entry.isDirectory()) {
        await visit(absolute);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`World import rejects special file: ${relativePath}`);
      }
      const extension = extname(entry.name).toLowerCase();
      if (extension !== '.md' && extension !== '.txt') {
        ignoredPaths.push(relativePath);
        continue;
      }
      if (files.length >= maximumWorldImportFiles) {
        throw new Error('World import exceeds its file-count limit');
      }
      const remainingBytes = maximumWorldImportBytes - totalBytes;
      const perFileLimit = Math.min(
        maximumWorldImportFileBytes,
        remainingBytes,
      );
      const bytes = await readSourceFile(root, relativePath, perFileLimit);
      totalBytes += bytes.length;
      if (totalBytes > maximumWorldImportBytes) {
        throw new Error('World import exceeds its total size limit');
      }
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      files.push({ path: relativePath, content });
    }
  }

  await visit(root);
  return { files, ignoredPaths };
}

export async function prepareWorldPackageDirectory(
  input: Omit<z.input<typeof worldPackageImportSchema>, 'files'> & {
    sourceDirectory: string;
  },
) {
  const { sourceDirectory, ...request } = input;
  const discovered = await readWorldImportDirectory(sourceDirectory);
  const prepared = await prepareWorldPackage({
    ...request,
    files: discovered.files,
  });
  return { ...prepared, ignoredPaths: discovered.ignoredPaths };
}
