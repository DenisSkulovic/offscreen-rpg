import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HeaderLink } from './header-link';

it('WEB-60 a header link keeps a 44 px touch target and passes on what it is given', () => {
  render(
    <HeaderLink href="/home" aria-current="page">
      Home
    </HeaderLink>,
  );
  const link = screen.getByRole('link', { name: 'Home' });
  expect(link).toHaveClass('min-h-11');
  expect(link).toHaveAttribute('href', '/home');
  expect(link).toHaveAttribute('aria-current', 'page');
});
