import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GoneNotice } from './gone-notice';

describe('GoneNotice', () => {
  it('STW-68 says what is gone, and takes the focus of what it replaces', () => {
    render(<GoneNotice text="This document is no longer available." />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'This document is no longer available.',
    );
    expect(screen.getByRole('status')).toHaveFocus();
  });
});
