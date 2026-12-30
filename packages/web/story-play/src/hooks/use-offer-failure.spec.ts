import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useOfferFailure } from './use-offer-failure';

const lost = new Error('lost');

it('SPW-75 an unknown outcome is told until the picture is seen being drawn, and not again', () => {
  const { result, rerender } = renderHook(
    (isBeingDrawn: boolean) =>
      useOfferFailure(isBeingDrawn, { status: 'failed', error: lost }),
    { initialProps: false },
  );
  expect(result.current.failure).toContain('not yet known');
  rerender(true);
  rerender(false);
  expect(result.current).toEqual({ failure: null, status: 'idle' });
});
