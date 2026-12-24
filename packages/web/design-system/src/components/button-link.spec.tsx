import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ButtonLink } from './button-link';

function RouterLink({ children, ...props }: ComponentProps<'a'>) {
  return (
    <a data-router="" {...props}>
      {children}
    </a>
  );
}

describe('ButtonLink', () => {
  it('DS-45 is a real link with the look of a button', () => {
    render(
      <ButtonLink href="/stories/new" variant="outline" className="w-full">
        New story
      </ButtonLink>,
    );
    const link = screen.getByRole('link', { name: 'New story' });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', '/stories/new');
    expect(link).not.toHaveAttribute('role');
    expect(link).toHaveAttribute('data-slot', 'button-link');
    expect(link).toHaveClass('inline-flex', 'border-border', 'w-full');
  });

  it('DS-45 takes the look on to the link element of the caller', () => {
    render(
      <ButtonLink render={<RouterLink href="/stories/new" />}>
        New story
      </ButtonLink>,
    );
    const link = screen.getByRole('link', { name: 'New story' });
    expect(link).toHaveAttribute('data-router');
    expect(link).toHaveAttribute('href', '/stories/new');
    expect(link).toHaveClass('bg-primary');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
