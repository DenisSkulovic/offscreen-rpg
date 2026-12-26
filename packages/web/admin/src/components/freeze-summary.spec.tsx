import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { change } from '../../test/fixtures/usage';
import { FreezeSummary } from './freeze-summary';

describe('FreezeSummary', () => {
  it('ADW-35 says that nothing is frozen and that there was no change', () => {
    render(<FreezeSummary subject="This account" state={null} />);
    expect(screen.getByText('This account is not frozen.')).toBeInTheDocument();
    expect(
      screen.getByText('No freeze was ever recorded.'),
    ).toBeInTheDocument();
  });

  it('ADW-35 ADW-52 ADW-71 shows that it is frozen, and who changed it, when to the minute, and why', () => {
    const view = render(
      <FreezeSummary subject="The whole platform" state={change(true, '4')} />,
    );
    expect(view.container).toHaveTextContent('The whole platform is frozen.');
    expect(view.container).toHaveTextContent(
      'Last change: frozen by operator-1',
    );
    expect(screen.getByText('Runaway spending')).toHaveAttribute('dir', 'auto');
    const at = view.container.querySelector('time');
    expect(at).toHaveAttribute('datetime', change(true, '4').changedAt);
    expect(at).toHaveTextContent(/^Jan \d, 2026, \d\d:\d\d \S+$/);
  });
});
