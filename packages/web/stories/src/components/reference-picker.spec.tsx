import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { describe, expect, it } from 'vitest';
import {
  collection,
  collectionsAnswer,
  OWNER_TAG,
  refusal,
} from '../../test/fixtures/api';
import { closed, renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { ReferencePicker, type ChosenReference } from './reference-picker';

/** The form's part: it holds what is attached. */
function Holder() {
  const [value, setValue] = useState<ChosenReference[]>([]);
  return (
    <ReferencePicker ownerTag={OWNER_TAG} value={value} onChange={setValue} />
  );
}

async function open() {
  const user = userEvent.setup();
  renderScoped(<Holder />);
  await user.click(screen.getByRole('button', { name: 'Add collections' }));
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Library collections' }),
  );
  return { user, dialog };
}

/** The dialog, and the checkbox of each own collection by its number, read once. */
const ownCollections = async () => {
  server.use(collectionsAnswer);
  const { user, dialog } = await open();
  const boxes = await dialog.findAllByRole('checkbox', { name: /^Lore 1/ });
  const box = (n: number) => {
    const found = boxes[n - 11];
    if (!found) {
      throw new Error(`no collection ${String(n)}`);
    }
    return found;
  };
  return { user, dialog, box };
};

describe('ReferencePicker', () => {
  it('STW-44 attaches up to the bound', async () => {
    const { user, box } = await ownCollections();
    const upToBound = [11, 12, 13, 14].slice(0, STORY_LIMITS.maxReferences);
    for (const n of upToBound) {
      await user.click(box(n));
    }
    for (const n of upToBound) {
      expect(box(n)).toBeChecked();
    }
    expect(box(15)).toHaveAccessibleName('Lore 15');
    expect(box(15)).toHaveAttribute('aria-disabled', 'true');
  });

  it('STW-44 detaches in the dialog or on the form, and moves the focus to Add collections', async () => {
    const { user, dialog, box } = await ownCollections();
    for (const n of [11, 12, 13]) {
      await user.click(box(n));
    }
    await user.click(box(12));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    const attached = within(
      screen.getByRole('list', { name: 'Attached collections' }),
    );
    expect(attached.getAllByRole('listitem')).toHaveLength(2);
    await user.click(attached.getByRole('button', { name: 'Remove Lore 11' }));
    expect(attached.queryByText('Lore 11')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add collections' }),
    ).toHaveFocus();
    expect(attached.getByText('Lore 13')).toBeVisible();
  });

  it('STW-44 attaches a collection shared with the participant', async () => {
    server.use(collectionsAnswer);
    const { user, dialog } = await open();
    const shared = within(
      dialog.getByRole('group', { name: 'Shared with you' }),
    );
    await user.click(await shared.findByRole('checkbox', { name: 'Lore 21' }));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    expect(screen.getByText('Lore 21')).toBeVisible();
  });

  it('STW-44 offers more while the cursor goes on, and lists a repeated collection once', async () => {
    server.use(
      http.get('*/api/collections', ({ request }) => {
        const query = new URL(request.url).searchParams;
        if (query.get('scope') === 'shared') {
          return HttpResponse.json({ items: [] });
        }
        return HttpResponse.json(
          query.has('cursor')
            ? { items: [collection(11), collection(12)] }
            : { items: [collection(11)], nextCursor: 'n' },
        );
      }),
    );
    const { user, dialog } = await open();
    await user.click(
      await dialog.findByRole('button', { name: 'More collections' }),
    );
    await dialog.findByRole('checkbox', { name: 'Lore 12' });
    expect(dialog.getAllByRole('checkbox', { name: 'Lore 11' })).toHaveLength(
      1,
    );
    expect(await dialog.findByText('None.')).toBeVisible();
    expect(
      dialog.queryByRole('button', { name: 'More collections' }),
    ).not.toBeInTheDocument();
  });

  it('STW-44 STW-30 alerts when the collections cannot be read, and Done still closes', async () => {
    server.use(http.get('*/api/collections', () => refusal(404, 'not_found')));
    const { user, dialog } = await open();
    await dialog.findAllByRole('alert');
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
  });
});
