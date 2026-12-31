import { queryOptions } from '@tanstack/react-query';
import {
  starterSetupSchema,
  startersSchema,
} from '@offscreen/story-play/schemas';
import { problemSchema, requestJson } from '@offscreen/web-http';

export const startersOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'starters'],
    queryFn: ({ signal }) =>
      requestJson({
        ownerTag,
        path: '/api/starters',
        schema: startersSchema,
        problemSchema,
        signal,
      }),
  });

/** One starter's prepared setup, under the list's key, so that reading the list again reads it too. */
export const starterSetupOptions = (ownerTag: string, key: string) =>
  queryOptions({
    queryKey: [...startersOptions(ownerTag).queryKey, key],
    queryFn: ({ signal }) =>
      requestJson({
        ownerTag,
        path: `/api/starters/${encodeURIComponent(key)}`,
        schema: starterSetupSchema,
        problemSchema,
        signal,
      }),
  });
