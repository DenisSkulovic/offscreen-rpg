import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { OfferRefusalNotice } from './offer-refusal';

describe('OfferRefusalNotice', () => {
  it.each([
    ['allowance_used_up', 'Your allowance is not enough to start a story.'],
    ['writing_paused', 'Writing is paused for now.'],
    ['writing_unavailable', 'Writing is unavailable right now.'],
  ] as const)(
    'STW-142 STW-143 says %s under its id and reads the offer again',
    async (refusal, why) => {
      const offer = catalogueRead({});
      render(<OfferRefusalNotice id="why" refusal={refusal} offer={offer} />);
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(why);
      expect(alert).toHaveAttribute('id', 'why');
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(offer.refetch).toHaveBeenCalledTimes(1);
    },
  );

  it('STW-142 says nothing while nothing is refused', () => {
    render(
      <OfferRefusalNotice id="why" refusal={null} offer={catalogueRead({})} />,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
