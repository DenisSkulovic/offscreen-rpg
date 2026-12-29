import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { problemSchema } from '@offscreen/web-http';
import { requestJson } from '@offscreen/web-http/server';
import {
  archiveHref,
  type ArchiveSelection,
  readArchiveAddress,
} from '../address';
import {
  documentOptions,
  documentsOptions,
  historyOptions,
  latestPassageOptions,
  passagesOptions,
  setupOptions,
  type StoryArchive,
} from '../queries';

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

/** Either the address of the latest passage, or the reads that fill the page's `HydrationBoundary`. */
type ArchiveFirstView =
  | { kind: 'redirect'; href: string }
  | { kind: 'render'; state: DehydratedState };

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
  // One attempt per read: `query` on a bare client does not retry, so a hanging API costs one deadline.
  const client = new QueryClient();
  const address = readArchiveAddress(
    new URLSearchParams(
      Object.entries(input.searchParams).flatMap(([name, value]) =>
        [value ?? []].flat().map((item) => [name, item]),
      ),
    ),
  );

  if (address.kind === 'latest') {
    const passage = await client
      .query(latestPassageOptions(archive))
      .catch(() => undefined);
    if (typeof passage === 'number') {
      return {
        kind: 'redirect',
        href: archiveHref(input.storyId, { passage }),
      };
    }
  }
  if (address.kind === 'passage') {
    await readSelection(client, archive, address);
  }
  return { kind: 'render', state: dehydrate(client) };
}

/** What the address of a passage names, and whether there is a setup to offer beside it. */
async function readSelection(
  client: QueryClient,
  archive: StoryArchive,
  { passage, open }: ArchiveSelection,
) {
  const ignoreFailure = () => undefined;
  await Promise.all([
    client.infiniteQuery(passagesOptions(archive)).catch(ignoreFailure),
    passage !== 0 && client.query(setupOptions(archive)).catch(ignoreFailure),
    client
      .infiniteQuery(documentsOptions(archive, passage))
      .catch(ignoreFailure),
    open &&
      client
        .query(documentOptions(archive, passage, open))
        .catch(ignoreFailure),
    open &&
      client
        .query(historyOptions(archive, passage, open.documentId))
        .catch(ignoreFailure),
  ]);
}
