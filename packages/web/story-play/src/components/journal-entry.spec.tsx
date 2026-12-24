import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JournalEntry } from './journal-entry';

describe('JournalEntry', () => {
  it('SPW-28 shows the options as text, with nothing to choose', () => {
    render(
      <ol>
        <JournalEntry
          storyId="s"
          passage={{
            number: 2,
            title: undefined,
            preview: 'Rain.',
            publishedAt: '2026-01-01T00:00:00.000Z',
            options: [{ label: 'Wait', risk: 'cold' }],
          }}
        />
      </ol>,
    );
    expect(screen.getByText('Wait (cold)')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
