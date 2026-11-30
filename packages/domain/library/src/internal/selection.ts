import { TextEncoder } from 'node:util';
import type {
  BrowseInput,
  Cursor,
  Descriptor,
  FindInput,
  Page,
} from '../contracts/knowledge.js';
import type {
  GrantTuple,
  KnowledgeView,
  MissionScope,
  UUID,
} from '../contracts/index.js';
import { captureLibraryValue } from '../server/capture.js';
import { LibraryError } from '../server/capture.js';

const textEncoder = new TextEncoder();

export const PAGE_SERIALIZED_BYTE_CAP = 65_536;

export type PrefixRange = Readonly<{
  lower: string | null;
  upper: string | null;
}>;

/** Half-open UTF-8 descendant range for a canonical directory prefix (SCHEMA §3). */
export function prefixDescendantRange(prefix: string): PrefixRange {
  if (prefix === '') {
    return { lower: null, upper: null };
  }
  return { lower: `${prefix}/`, upper: `${prefix}0` };
}

export function grantsTuplesEqual(
  left: readonly GrantTuple[],
  right: readonly GrantTuple[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    for (let field = 0; field < 5; field += 1) {
      if (a[field] !== b[field]) {
        return false;
      }
    }
  }
  return true;
}

export function missionScopesEqual(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
}

export function knowledgeViewsEqual(left: KnowledgeView, right: KnowledgeView): boolean {
  const a = left.storyRoot;
  const b = right.storyRoot;
  return (
    a.libraryId === b.libraryId &&
    a.rootId === b.rootId &&
    a.digest === b.digest &&
    a.format === b.format &&
    left.attachments.id === right.attachments.id &&
    left.attachments.digest === right.attachments.digest
  );
}

export function cursorMatchesBrowseRequest(
  cursor: Cursor,
  scope: MissionScope,
  view: KnowledgeView,
  input: BrowseInput,
  grants: readonly GrantTuple[],
): boolean {
  return (
    cursor.format === 'library.cursor.v1' &&
    missionScopesEqual(cursor.scope, scope) &&
    knowledgeViewsEqual(cursor.view, view) &&
    cursor.attachmentId === input.attachmentId &&
    cursor.prefix === (input.prefix ?? '') &&
    cursor.query === null &&
    cursor.limit === input.limit &&
    grantsTuplesEqual(cursor.grants, grants)
  );
}

export function cursorMatchesFindRequest(
  cursor: Cursor,
  scope: MissionScope,
  view: KnowledgeView,
  input: FindInput,
  grants: readonly GrantTuple[],
): boolean {
  return (
    cursor.format === 'library.cursor.v1' &&
    missionScopesEqual(cursor.scope, scope) &&
    knowledgeViewsEqual(cursor.view, view) &&
    cursor.attachmentId === input.attachmentId &&
    cursor.prefix === (input.prefix ?? '') &&
    cursor.query === input.query &&
    cursor.limit === input.limit &&
    grantsTuplesEqual(cursor.grants, grants)
  );
}

function pageSerializedByteLength(page: Page): number {
  const json = JSON.stringify(page);
  return textEncoder.encode(json).length;
}

/**
 * Truncate descriptors to the longest leading prefix whose serialized Page fits the byte cap,
 * including a continuation cursor when entries are omitted.
 */
export function fitPageToSerializedByteCap(input: Readonly<{
  entries: readonly Descriptor[];
  hasMoreFromQuery: boolean;
  buildContinuation: (lastPath: string) => Cursor;
}>): Page {
  const { entries, hasMoreFromQuery, buildContinuation } = input;
  if (entries.length === 0) {
    return { entries: [], continuation: null };
  }

  const total = entries.length;
  for (let count = total; count >= 1; count -= 1) {
    const slice = entries.slice(0, count);
    const omitted =
      hasMoreFromQuery || count < total;
    const continuation = omitted
      ? buildContinuation(slice[count - 1]!.path)
      : null;
    const page: Page = { entries: slice, continuation };
    if (pageSerializedByteLength(page) <= PAGE_SERIALIZED_BYTE_CAP) {
      return page;
    }
  }

  const single: Page = {
    entries: [entries[0]!],
    continuation: buildContinuation(entries[0]!.path),
  };
  if (pageSerializedByteLength(single) <= PAGE_SERIALIZED_BYTE_CAP) {
    return single;
  }

  throw new LibraryError('limit-exceeded');
}

/** Validate page shape against capture rules without exceeding cap (for descriptor construction). */
export function assertDescriptorCapturable(descriptor: Descriptor): void {
  captureLibraryValue(descriptor, PAGE_SERIALIZED_BYTE_CAP);
}

export function sortGrantAttachmentIds(grants: readonly GrantTuple[]): UUID[] {
  return [...grants.map((grant) => grant[0])].sort((left, right) => {
    return left < right ? -1 : left > right ? 1 : 0;
  });
}