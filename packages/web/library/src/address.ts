/*
 * The archive address is the only owner of the selection: the screen reads it from the URL and
 * changes it by adding a browser history entry (LW-7, LW-8).
 */

/** A document version open in the archive, read from character `start`. */
export interface OpenDocument {
  documentId: string;
  versionId: string;
  start: number;
}

export type ArchiveAddress =
  | { kind: 'latest' }
  | { kind: 'publication'; publicationId: string; open?: OpenDocument }
  | { kind: 'invalid' };

export interface ArchiveSelection {
  publicationId: string;
  open?: OpenDocument;
}

interface SearchParams {
  get(name: string): string | null;
}

const INVALID: ArchiveAddress = { kind: 'invalid' };

export function readArchiveAddress(params: SearchParams): ArchiveAddress {
  const publicationId = params.get('publication');
  const documentId = params.get('document');
  const versionId = params.get('version');
  const start = params.get('start');
  const hasDocumentPart = [documentId, versionId, start].some(Boolean);
  if (!publicationId) {
    return hasDocumentPart ? INVALID : { kind: 'latest' };
  }
  if (!hasDocumentPart) {
    return { kind: 'publication', publicationId };
  }
  if (!documentId || !versionId) {
    return INVALID;
  }
  if (start && !/^\d+$/.test(start)) {
    return INVALID;
  }
  return {
    kind: 'publication',
    publicationId,
    open: { documentId, versionId, start: Number(start ?? 0) },
  };
}

export function storyHref(storyId: string): string {
  return `/stories/${encodeURIComponent(storyId)}`;
}

/** Without a selection, the address of the latest publication. */
export function archiveHref(
  storyId: string,
  selection?: ArchiveSelection,
): string {
  const base = `${storyHref(storyId)}/archive`;
  if (!selection) {
    return base;
  }
  const params = new URLSearchParams({ publication: selection.publicationId });
  const { open } = selection;
  if (open) {
    params.set('document', open.documentId);
    params.set('version', open.versionId);
    if (open.start > 0) {
      params.set('start', String(open.start));
    }
  }
  return `${base}?${params}`;
}

/**
 * Adds a history entry for a new selection. Next keeps `useSearchParams` in step with native
 * `pushState`, and the server does not render the page again for a change it already holds.
 */
export function showSelection(href: string) {
  window.history.pushState(null, '', href);
}
