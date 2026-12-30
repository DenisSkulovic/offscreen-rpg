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

  const entry = (pictures?: number) =>
    render(
      <ol>
        <JournalEntry
          storyId="s"
          passage={{
            number: 2,
            preview: 'Rain.',
            publishedAt: '2026-01-01T00:00:00.000Z',
            options: [],
            pictures,
          }}
        />
      </ol>,
    );

  it.each([
    [1, '1 picture'],
    [3, '3 pictures'],
  ])(
    'SPW-127 an entry says how many shown pictures its passage has and loads none (%i)',
    (pictures, words) => {
      const view = entry(pictures);

      expect(screen.getByText(words)).toBeVisible();
      expect(view.container.querySelector('img')).toBeNull();
    },
  );

  it.each([undefined, 0])(
    'SPW-127 an entry without a shown picture says nothing of pictures (%s)',
    (pictures) => {
      entry(pictures);

      expect(screen.queryByText(/picture/u)).not.toBeInTheDocument();
    },
  );

  it('SPW-76 the count of pictures is marked to go with art turned off', () => {
    entry(2);

    expect(screen.getByText('2 pictures')).toHaveAttribute('data-scenery');
  });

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
