import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StartProblems } from './start-problems';

describe('StartProblems', () => {
  it('STW-30 STW-14 alerts why the last start did not go', () => {
    render(
      <StartProblems
        outcome={{ refused: 'writing_paused' }}
        unreadable={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Writing is paused for now.',
    );
  });

  it('STW-18 alerts that an unreadable record stops this tab from sending', () => {
    render(<StartProblems outcome={null} unreadable />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'cannot read its record',
    );
  });

  it('STW-30 shows nothing when there is nothing to say', () => {
    const { container } = render(
      <StartProblems outcome="unknown" unreadable={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
