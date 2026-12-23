import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { id, story } from '../../test/fixtures/api';
import { StoryRow } from './story-row';

describe('StoryRow', () => {
  it('STW-6 titles the story, names the profile that writes it and opens it', () => {
    render(<StoryRow story={{ ...story(1, 'Tides'), profileName: 'Noir' }} />);
    expect(screen.getByRole('heading', { name: 'Tides' })).toBeVisible();
    expect(screen.getByText('Noir')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Tides' })).toHaveAttribute(
      'href',
      `/stories/${id(1)}`,
    );
  });

  it('STW-9 says that a story is still being started', () => {
    render(<StoryRow story={story(1, 'Tides', 'being_started')} />);
    expect(screen.getByText('Being started')).toBeVisible();
  });

  it.todo(
    'STW-10 each story shows its premise, situation, waiting state and last participation',
  );
  it.todo('STW-38 an ended story is listed as ended');
});
