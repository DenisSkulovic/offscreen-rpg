import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  collection,
  collectionsAnswer,
  OWNER_TAG,
  refusal,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import type { ChosenReference } from '../start.types';
import { referenceCatalogueOptions } from '../queries';
import { ReferenceCatalogue } from './reference-catalogue';

const chosen = (n: number): ChosenReference => {
  const { collectionId, title } = collection(n);
  return { collectionId, title };
};
const show = (value: ChosenReference[] = []) => {
  const onChange = vi.fn();
  const { client } = renderScoped(
    <ReferenceCatalogue
      ownerTag={OWNER_TAG}
      scope="mine"
      value={value}
      onChange={onChange}
      onLookInside={vi.fn()}
    />,
  );
  return { client, onChange };
};
const box = (n: number) =>
  screen.findByRole('checkbox', { name: `Lore ${String(n)}` });
const answer = (respond: () => Response) => {
  server.use(http.get('*/api/collections', respond));
};

describe('ReferenceCatalogue', () => {
  it('STW-44 attaches one more up to the bound', async () => {
    server.use(collectionsAnswer);
    const upTo = [11, 12, 13, 14].slice(0, STORY_LIMITS.maxReferences);
    const attached = upTo.slice(0, -1).map(chosen);
    const { onChange } = show(attached);
    await userEvent.click(await box(14));
    expect(onChange.mock.calls).toEqual([[{ references: upTo.map(chosen) }]]);
  });

  it('STW-44 at the bound detaches one, and offers no other', async () => {
    server.use(collectionsAnswer);
    const attached = [11, 12, 13, 14].map(chosen);
    const { onChange } = show(attached);
    expect(await box(15)).toHaveAttribute('aria-disabled', 'true');
    expect(await box(12)).toBeChecked();
    await userEvent.click(await box(12));
    expect(onChange.mock.calls).toEqual([
      [{ references: [11, 13, 14].map(chosen) }],
    ]);
  });

  it('STW-7 STW-55 reads more on request, lists a repeated collection once, and gives the focus to the list at the end', async () => {
    server.use(
      http.get('*/api/collections', ({ request }) =>
        HttpResponse.json(
          request.url.includes('cursor')
            ? { items: [collection(11), collection(12)] }
            : { items: [collection(11)], nextCursor: 'n' },
        ),
      ),
    );
    show();
    const more = await screen.findByRole('button', {
      name: 'More collections',
    });
    more.focus();
    await userEvent.keyboard('{Enter}');
    await box(12);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    await waitFor(() => {
      expect(
        screen.getByRole('group', { name: 'Your collections' }),
      ).toHaveFocus();
    });
    expect(more).not.toBeInTheDocument();
  });

  it('STW-60 STW-30 says that it loads, then that there is none', async () => {
    answer(() => HttpResponse.json({ items: [] }));
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByText('There are none.')).toBeVisible();
  });

  it('STW-60 STW-30 alerts when it cannot be read, and reads again on request', async () => {
    answer(() => refusal(404, 'not_found'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can begin without them.',
    );
    expect(screen.queryByText('There are none.')).not.toBeInTheDocument();
    server.use(collectionsAnswer);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await box(11)).toBeEnabled();
  });

  it('STW-7 says that the list is not complete when more cannot be read', async () => {
    server.use(
      http.get('*/api/collections', ({ request }) =>
        request.url.includes('cursor')
          ? refusal(404, 'not_found')
          : HttpResponse.json({ items: [collection(11)], nextCursor: 'n' }),
      ),
    );
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'More collections' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The list above is not complete.',
    );
    expect(await box(11)).toBeEnabled();
  });

  it('STW-60 keeps what was read when a refresh fails, with a notice', async () => {
    server.use(collectionsAnswer);
    const { client } = show();
    await box(11);
    answer(() => refusal(404, 'not_found'));
    await client.invalidateQueries({
      queryKey: referenceCatalogueOptions(OWNER_TAG, 'mine').queryKey,
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be refreshed',
    );
    expect(await box(11)).toBeEnabled();
  });
});
