import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { problemSchema } from '@offscreen/story-play/renewal/schemas';
import { requestJson } from '@offscreen/web-http/server';
import { archiveHref, readArchiveAddress } from '../address';
import {
  documentOptions,
  documentsOptions,
  historyOptions,
  latestPassageOptions,
  passagesOptions,
  type StoryArchive,
} from '../queries';

/**
 * One attempt per server read: a failed read is left to the browser, which has its own retry, so a
 * hanging API delays the page by one deadline at most.
 */
function once<T extends object>(options: T): T & { retry: false } {
  return { ...options, retry: false };
}

export interface LoadArchiveInput {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
  storyId: string;
  /** The page's search parameters, as Next passes them. */
  searchParams: Record<string, string | string[] | undefined>;
}

/** Either the address of the latest passage, or the reads that render the first view. */
export type ArchiveFirstView =
  | { kind: 'redirect'; href: string }
  | { kind: 'render'; initial: DehydratedState };

function toSearchParams(record: LoadArchiveInput['searchParams']) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    for (const item of [value ?? []].flat()) {
      params.append(key, item);
    }
  }
  return params;
}

/**
 * The first view, read on the server (LW-10). A failed read is simply left out: the screen
 * then reads it in the browser, where a refusal and an outage are told apart.
 */
export async function loadArchive(
  input: LoadArchiveInput,
): Promise<ArchiveFirstView> {
  const archive: StoryArchive = {
    storyId: input.storyId,
    ownerTag: input.ownerTag,
    readJson: (path, schema) =>
      requestJson({
        origin: input.apiOrigin,
        cookie: input.cookie,
        path,
        ownerTag: input.ownerTag,
        schema,
        problemSchema,
      }),
  };
  const client = new QueryClient();
  const address = readArchiveAddress(toSearchParams(input.searchParams));

  if (address.kind === 'latest') {
    const latest = await client
      .query(once(latestPassageOptions(archive)))
      .catch(() => undefined);
    const newest = latest?.items[0];
    if (newest) {
      return {
        kind: 'redirect',
        href: archiveHref(input.storyId, { passage: newest.number }),
      };
    }
  }
  if (address.kind === 'passage') {
    const { passage, open } = address;
    const ignoreFailure = () => undefined;
    await Promise.all([
      client.infiniteQuery(once(passagesOptions(archive))).catch(ignoreFailure),
      client
        .infiniteQuery(once(documentsOptions(archive, passage)))
        .catch(ignoreFailure),
      open &&
        client
          .query(once(documentOptions(archive, passage, open)))
          .catch(ignoreFailure),
      open &&
        client
          .query(once(historyOptions(archive, passage, open.documentId)))
          .catch(ignoreFailure),
    ]);
  }
  return { kind: 'render', initial: dehydrate(client) };
}
