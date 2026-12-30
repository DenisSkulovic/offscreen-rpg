import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OfferRefusalNotice } from './offer-refusal';

/** The read of the start offer, answering with `refusal` when it is read again. */
const read = () => ({
  isFetching: false,
  refetch: vi.fn(() =>
    Promise.resolve({ data: { refusal: 'writing_paused' as const } }),
  ),
});

describe('OfferRefusalNotice', () => {
  it.each([
    [
      'allowance_used_up',
      'Your allowance is not enough to start a story. Only the operator of Storyhand can raise it.',
    ],
    [
      'writing_paused',
      'Writing is paused for now. You can begin after the pause is lifted.',
    ],
    [
      'writing_unavailable',
      'Writing is unavailable right now. Try again later.',
    ],
  ] as const)(
    'STW-142 STW-143 STW-145 says %s under its id and reads the offer again',
    async (refusal, why) => {
      const offer = read();
      render(
        <OfferRefusalNotice
          id="why"
          refusal={refusal}
          offer={offer}
          onLifted={vi.fn()}
        />,
      );
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(why);
      expect(alert).toHaveAttribute('id', 'why');
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(offer.refetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['lifts', null, 1],
    ['keeps', 'writing_paused', 0],
  ] as const)(
    'STW-146 where the button %s the refusal, tells that it did so %s',
    async (_name, refusal, told) => {
      const onLifted = vi.fn();
      const offer = {
        isFetching: false,
        refetch: () => Promise.resolve({ data: { refusal } }),
      };
      render(
        <OfferRefusalNotice
          id="why"
          refusal="writing_paused"
          offer={offer}
          onLifted={onLifted}
        />,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(onLifted).toHaveBeenCalledTimes(told);
    },
  );

  it('STW-142 says nothing while nothing is refused', () => {
    render(
      <OfferRefusalNotice
        id="why"
        refusal={null}
        offer={read()}
        onLifted={vi.fn()}
      />,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
