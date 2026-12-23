import { useMutation } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { queryRetryButton, retryButton } from '../../test/fixtures/actions';
import { renderWithClient } from '../../test/fixtures/render';
import { ChangeOutcome } from './change-outcome';

interface Receipt {
  status: 'applied' | 'sameCommand';
  version: string;
}

/** A real mutation of one frozen command, started by a button, with its outcome. */
function Sent({
  answer,
  refusal,
}: {
  answer: (command: string) => Promise<Receipt>;
  refusal?: string | undefined;
}) {
  const save = useMutation({ mutationFn: answer });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          save.mutate('command-1');
        }}
      >
        Send
      </button>
      <ChangeOutcome
        save={save}
        refusal={refusal}
        target={(command) => `the target of ${command}`}
      />
    </>
  );
}

async function send(
  answer: (command: string) => Promise<Receipt>,
  refusal?: string,
) {
  const user = userEvent.setup();
  renderWithClient(<Sent answer={answer} refusal={refusal} />);
  await user.click(screen.getByRole('button', { name: 'Send' }));
  return user;
}

const applied = () =>
  Promise.resolve<Receipt>({ status: 'applied', version: '9' });
const failed = () => Promise.reject(new Error('lost'));

describe('ChangeOutcome', () => {
  it.each([
    [
      'saved',
      applied,
      undefined,
      'status',
      /^Saved to the target of command-1/,
    ],
    ['refused', failed, 'stale.', 'alert', /^Not saved to the target/],
    ['unknown', failed, undefined, 'alert', /may or may not have been saved/],
  ] as const)(
    'ADW-24 ADW-27 moves focus to a %s outcome when it arrives and announces it',
    async (name, answer, refusal, role, text) => {
      await send(answer, refusal);
      const region = within(screen.getByRole(role));
      const outcome = (await region.findByText(text)).closest(
        '[tabindex="-1"]',
      );
      expect(outcome).not.toBeNull();
      await waitFor(() => {
        expect(outcome).toHaveFocus();
      });
    },
  );

  it('ADW-19 shows a sameCommand receipt as already saved', async () => {
    await send(() =>
      Promise.resolve<Receipt>({ status: 'sameCommand', version: '9' }),
    );
    expect(
      await screen.findByText(
        /Already saved to the target of command-1 as version 9/,
      ),
    ).toBeInTheDocument();
  });

  it('ADW-20 names the target and the reason of a refusal and offers no retry', async () => {
    await send(failed, 'the limit changed.');
    expect(
      await screen.findByText(/Not saved to the target of command-1/),
    ).toHaveTextContent(
      'Not saved to the target of command-1: the limit changed.',
    );
    expect(queryRetryButton()).not.toBeInTheDocument();
  });

  it('ADW-21 ADW-28 offers an unconfirmed change a retry that sends the same command on request', async () => {
    const answer = vi.fn<(command: string) => Promise<Receipt>>(failed);
    const user = await send(answer);
    await screen.findByText(/may or may not have been saved/);
    expect(answer).toHaveBeenCalledTimes(1);
    await user.click(retryButton());
    expect(answer).toHaveBeenCalledTimes(2);
    expect(answer.mock.calls[1]?.[0]).toBe('command-1');
  });

  it('ADW-27 retries the same change with the keyboard, from the outcome that has focus', async () => {
    const answer = vi.fn<(command: string) => Promise<Receipt>>(failed);
    const user = await send(answer);
    await screen.findByText(/may or may not have been saved/);
    await user.tab();
    expect(retryButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(answer).toHaveBeenCalledTimes(2);
    expect(answer.mock.calls[1]?.[0]).toBe('command-1');
  });
});
