import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { id, OWNER_TAG, refusal } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { RenameStory } from './rename-story';

/** The window as the list holds it, with the name the list reads, which a press can change. */
function Held({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('A lamp');
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setName('A bell');
        }}
      >
        read another name
      </button>
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        open again
      </button>
      <RenameStory
        ownerTag={OWNER_TAG}
        storyId={id(1)}
        name={name}
        isOpen={isOpen}
        onClose={() => {
          onClose();
          setIsOpen(false);
        }}
      />
    </>
  );
}

const show = (onClose = vi.fn()) => {
  renderScoped(<Held onClose={onClose} />);
  return screen.getByRole('textbox', { name: 'Name' });
};
const save = () =>
  userEvent.click(screen.getByRole('button', { name: 'Save name' }));
/** Behind the open window, so it takes no pointer. */
const readAnotherName = () => {
  act(() => {
    screen.getByText('read another name').click();
  });
};

/** Answers the change of a name with `answer`, and records what was sent. */
const serveName = (answer: () => Response | Promise<Response>) => {
  const sent: unknown[] = [];
  server.use(
    http.put('*/api/stories/:storyId/name', async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
  return sent;
};
const saved = () => HttpResponse.json({ name: 'The keeper' });
const closed = () =>
  waitFor(() => {
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

describe('Rename a story', () => {
  it('STW-110 STW-111 stores the new name with the one it replaces, and closes', async () => {
    const sent = serveName(saved);
    const onClose = vi.fn();
    const field = show(onClose);
    expect(field).toHaveValue('A lamp');
    await userEvent.clear(field);
    await userEvent.type(field, ' The keeper ');
    await save();
    await closed();
    expect(sent).toEqual([{ name: 'The keeper', replaces: 'A lamp' }]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('STW-110 sends neither a blank nor a too long name, and says why', async () => {
    const sent = serveName(saved);
    const field = show();
    await userEvent.clear(field);
    await save();
    expect(
      screen.getByText('Enter a name of at most 200 characters.'),
    ).toBeVisible();
    await userEvent.click(field);
    await userEvent.paste('a'.repeat(201));
    await save();
    expect(sent).toEqual([]);
  });

  it('STW-111 replaces the name that was shown when the window opened, whatever is read since', async () => {
    const sent = serveName(saved);
    show();
    readAnotherName();
    await save();
    await closed();
    expect(sent).toEqual([{ name: 'A lamp', replaces: 'A lamp' }]);
  });

  it('STW-111 says which name the story has after a change elsewhere, and a second Save replaces that one', async () => {
    let answer = () => refusal(409, 'out_of_date');
    const sent = serveName(() => answer());
    const field = show();
    await userEvent.type(field, ' two');
    readAnotherName();
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The name was changed elsewhere. It is now “A bell”. Save again to replace it.',
    );
    expect(field).toHaveValue('A lamp two');
    answer = saved;
    await save();
    await closed();
    expect(sent).toEqual([
      { name: 'A lamp two', replaces: 'A lamp' },
      { name: 'A lamp two', replaces: 'A bell' },
    ]);
  });

  it('STW-111 keeps what was typed and says that a name was not saved, or that this is not known', async () => {
    let answer = () => refusal(404, 'not_found');
    serveName(() => answer());
    const field = show();
    await userEvent.type(field, ' two');
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The name was not saved.',
    );
    answer = () => refusal(500, 'internal_error');
    await save();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'It is not known whether the name was saved.',
      );
    });
    expect(field).toHaveValue('A lamp two');
  });

  it('STW-111 closed and opened again while the name is on its way, shows the wait and leaves no dead button', async () => {
    const sent = serveName(async () => {
      await delay(100);
      return saved();
    });
    show();
    await save();
    await userEvent.keyboard('{Escape}');
    await closed();
    await userEvent.click(screen.getByText('open again'));
    expect(screen.getByText('Saving the name.')).toBeInTheDocument();
    await closed();
    expect(sent).toHaveLength(1);
  });
});
