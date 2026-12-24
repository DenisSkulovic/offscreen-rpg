import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextLink } from './text-link';

describe('TextLink', () => {
  it('DS-45 is a real link in the link color', () => {
    render(<TextLink href="/billing">Billing</TextLink>);
    const link = screen.getByRole('link', { name: 'Billing' });
    expect(link).toHaveAttribute('href', '/billing');
    expect(link).not.toHaveAttribute('role');
    expect(link).toHaveAttribute('data-slot', 'text-link');
    expect(link).toHaveClass('text-link', 'underline');
  });

  it('DS-45 takes the look on to the link element of the caller', () => {
    render(
      <TextLink
        render={
          <a href="/billing" data-router="">
            Billing
          </a>
        }
      />,
    );
    const link = screen.getByRole('link', { name: 'Billing' });
    expect(link).toHaveAttribute('data-router');
    expect(link).toHaveClass('text-link');
  });
});
