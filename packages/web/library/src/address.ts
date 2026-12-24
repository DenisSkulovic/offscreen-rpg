/*
 * The archive address is the only owner of the selection: the screen reads it from the URL and
 * changes it by adding a browser history entry (LW-7, LW-8).
 */

/** A document version open in the archive. */
export interface OpenedVersion {
  documentId: string;
  versionId: string;
}

export type ArchiveAddress =
  | { kind: 'latest' }
  | ({ kind: 'passage' } & ArchiveSelection)
  | { kind: 'invalid' };

export interface ArchiveSelection {
  passage: number;
  open?: OpenedVersion;
}

const INVALID: ArchiveAddress = { kind: 'invalid' };

export function readArchiveAddress(
  params: Pick<URLSearchParams, 'get'>,
): ArchiveAddress {
  const passage = params.get('passage');
  const documentId = params.get('document');
  const versionId = params.get('version');
  const hasDocumentPart = documentId !== null || versionId !== null;
  if (!passage && !hasDocumentPart) {
    return { kind: 'latest' };
  }
  if (!passage || !/^(0|[1-9]\d{0,8})$/.test(passage)) {
    return INVALID;
  }
  if (!hasDocumentPart) {
    return { kind: 'passage', passage: Number(passage) };
  }
  if (!documentId || !versionId) {
    return INVALID;
  }
  return {
    kind: 'passage',
    passage: Number(passage),
    open: { documentId, versionId },
  };
}

export function storyHref(storyId: string): string {
  return `/stories/${encodeURIComponent(storyId)}`;
}

/** Without a selection, the address of the latest passage. */
export function archiveHref(
  storyId: string,
  selection?: ArchiveSelection,
): string {
  const base = `${storyHref(storyId)}/archive`;
  if (!selection) {
    return base;
  }
  const params = new URLSearchParams({ passage: String(selection.passage) });
  const { open } = selection;
  if (open) {
    params.set('document', open.documentId);
    params.set('version', open.versionId);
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
