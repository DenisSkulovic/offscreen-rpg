import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  collectionsAnswer,
  documentAnswer,
  documentListAnswer,
  documentPage,
  documentRange,
  documentSummary,
  id,
  OWNER_TAG,
  recordRequests,
} from '../../test/fixtures/api';
import { closed, renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import type { ChosenReference } from '../start.types';
import { ReferencePicker } from './reference-picker';
// Loaded before the cases, so that none of them waits for its transform.
import './document-text';

/** The form's part: it holds what is attached. */
const onChange = vi.fn();

function Holder({ initial }: { initial: ChosenReference[] }) {
  const [value, setValue] = useState<readonly ChosenReference[]>(initial);
  return (
    <ReferencePicker
      ownerTag={OWNER_TAG}
      value={value}
      onChange={(patch) => {
        onChange(patch);
        setValue(patch.references);
      }}
    />
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const press = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const lore = `/api/collections/${id(11)}/editions/1/documents`;

async function lookInside() {
  const view = renderScoped(<Holder initial={[]} />);
  await userEvent.click(button('Add collections'));
  await press('Look inside Lore 11');
  return view;
}

const twoDocuments = () =>
  documentListAnswer(() =>
    documentPage([documentSummary(1), documentSummary(2)]),
  );

describe('ReferencePicker', () => {
  it('STW-44 detaches on the form, and moves the focus to Add collections', async () => {
    renderScoped(
      <Holder
        initial={[
          { collectionId: id(11), title: 'Lore 11' },
          { collectionId: id(13), title: 'Lore 13' },
        ]}
      />,
    );
    const attached = screen.getByRole('list', { name: 'Attached collections' });
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Lore 11' }),
    );
    expect(attached).not.toHaveTextContent('Lore 11');
    expect(attached).toHaveTextContent('Lore 13');
    expect(
      screen.getByRole('button', { name: 'Add collections' }),
    ).toHaveFocus();
  });

  it('STW-44 attaches at once, own collections and those shared with the participant', async () => {
    server.use(collectionsAnswer);
    renderScoped(<Holder initial={[]} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Add collections' }),
    );
    const shared = within(
      screen.getByRole('group', { name: 'Shared with you' }),
    );
    expect(
      screen.getByRole('group', { name: 'Your collections' }),
    ).toBeVisible();
    await userEvent.click(
      await shared.findByRole('checkbox', { name: 'Lore 21' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await closed();
    expect(
      screen.getByRole('list', { name: 'Attached collections' }),
    ).toHaveTextContent('Lore 21');
  });
});

describe('Looking inside a collection', () => {
  it('STW-50 STW-130 lists the documents a page at a time in the same window, and attaches nothing', async () => {
    const sent = recordRequests();
    server.use(
      collectionsAnswer,
      documentListAnswer((cursor) =>
        cursor === null
          ? documentPage([documentSummary(1)], 'next')
          : documentPage([documentSummary(2)]),
      ),
    );
    await lookInside();
    expect(screen.getByRole('heading', { name: 'Lore 11' })).toHaveFocus();
    await press('More documents');
    expect(await screen.findByRole('button', { name: 'Page 2' })).toBeVisible();
    expect(button('Page 1')).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(sent.slice(-2)).toEqual([lore, `${lore}?cursor=next`]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('STW-130 going back shows the list as it was left, with the focus on the entry', async () => {
    server.use(
      collectionsAnswer,
      twoDocuments(),
      documentAnswer(() => documentRange('Text.')),
    );
    await lookInside();
    await press('Page 2');
    expect(await screen.findByText('Text.')).toBeVisible();
    await press('Back to documents');
    expect(button('Page 2')).toHaveFocus();
    expect(screen.queryByText('Text.')).not.toBeInTheDocument();
    await press('Back to collections');
    expect(button('Look inside Lore 11')).toHaveFocus();
    expect(screen.getAllByRole('checkbox')).toHaveLength(6);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('STW-130 the keyboard goes in and back', async () => {
    server.use(collectionsAnswer, twoDocuments());
    renderScoped(<Holder initial={[]} />);
    await userEvent.click(button('Add collections'));
    const entry = await screen.findByRole('button', {
      name: 'Look inside Lore 11',
    });
    entry.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByRole('button', { name: 'Page 1' });
    button('Back to collections').focus();
    await userEvent.keyboard('{Enter}');
    expect(entry).toHaveFocus();
  });

  it('STW-132 keeps nothing that was read once the view is left', async () => {
    server.use(
      collectionsAnswer,
      twoDocuments(),
      documentAnswer(() => documentRange('A private line.')),
    );
    const { client } = await lookInside();
    await press('Page 1');
    await screen.findByText('A private line.');
    const stored = () => JSON.stringify(window.sessionStorage);
    expect(stored()).not.toContain('private');
    await press('Back to documents');
    await press('Back to collections');
    const kept = () =>
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      );
    await vi.waitFor(() => {
      expect(kept()).not.toContain('private');
    });
    expect(kept()).not.toContain('Page 1');
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible();
  });
});
