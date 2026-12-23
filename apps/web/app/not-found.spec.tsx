import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import NotFound from './not-found';

describe('not-found page', () => {
  afterEach(cleanup);

  it('WEB-3 the not-found page links home', () => {
    render(<NotFound />);
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
