import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JournalEntry } from './journal-entry';

describe('JournalEntry', () => {
  it('SPW-29 SPW-30 SPW-51 shows a passage with its options as text, and a place and a way to open it', () => {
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
    expect(
      screen.getByRole('heading', { level: 2, name: 'Passage 2' }),
    ).toBeVisible();
    expect(screen.getByText('Rain.')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('Wait (cold)')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    const open = screen.getByRole('link', { name: 'Open passage 2' });
    expect(open).toHaveAttribute('href', '/stories/s/history/2');
    expect(open.closest('#entry-2')).toBeInTheDocument();
  });

  // Not built: the first words of a passage look like all of it.
  it.fails('SPW-67 says that the words shown are a preview', () => {
    render(
      <ol>
        <JournalEntry
          storyId="s"
          passage={{
            number: 2,
            preview: 'Rain.',
            publishedAt: '2026-01-01T00:00:00.000Z',
            options: [],
          }}
        />
      </ol>,
    );
    expect(screen.getByText(/preview/i)).toBeInTheDocument();
  });

  // Not built: a passage offers no pictures yet.
  it.todo(
    'SPW-127 an entry says how many pictures its passage has and loads none',
  );

  it('SPW-132 the entry of the passage that ended the story says so', () => {
    render(
      <ol>
        <JournalEntry
          storyId="s"
          passage={{
            number: 2,
            preview: 'Rain.',
            publishedAt: '2026-01-01T00:00:00.000Z',
            options: [],
            ends: true,
          }}
        />
      </ol>,
    );

    expect(screen.getByText('The story ended here.')).toBeVisible();
  });
});
