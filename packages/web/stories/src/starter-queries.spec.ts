import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { OWNER_TAG, starters } from '../test/fixtures/api';
import { server } from '../test/server';
import { starterSetupOptions, startersOptions } from './starter-queries';

const read = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('the reads of starters', () => {
  it('STW-42 reads the starters from the list of starters', async () => {
    server.use(
      http.get('*/api/starters', () =>
        HttpResponse.json({ items: starters() }),
      ),
    );
    await expect(read().query(startersOptions(OWNER_TAG))).resolves.toEqual({
      items: starters(),
    });
  });

  it('STW-152 keys a setup under the list, so that reading the list again covers it', () => {
    const { queryKey } = startersOptions(OWNER_TAG);
    expect(
      starterSetupOptions(OWNER_TAG, 'harbour').queryKey.slice(
        0,
        queryKey.length,
      ),
    ).toEqual(queryKey);
  });
});
