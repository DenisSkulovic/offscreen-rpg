import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SkipLink } from './skip-link';

// That it is the first control and moves the focus is proven on the built server (test/server).
it('WEB-67 names the way to the content and leads to it', () => {
  render(<SkipLink />);
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute(
    'href',
    '#content',
  );
});
