import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { collectionsAnswer, id, OWNER_TAG } from '../../test/fixtures/api';
import { closed, renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import type { ChosenReference } from '../start.types';
import { ReferencePicker } from './reference-picker';

/** The form's part: it holds what is attached. */
function Holder({ initial }: { initial: ChosenReference[] }) {
  const [value, setValue] = useState<readonly ChosenReference[]>(initial);
  return (
    <ReferencePicker
      ownerTag={OWNER_TAG}
      value={value}
      onChange={({
        references,
      }: {
        references: readonly ChosenReference[];
      }) => {
        setValue(references);
      }}
    />
  );
}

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
