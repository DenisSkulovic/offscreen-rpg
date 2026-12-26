import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { id, story } from '../../test/fixtures/api';
import { HomeEntry } from './home-entry';

describe('HomeEntry', () => {
  it.each([
    ['Begin without a story', [], false, 'Begin', '/stories/new'],
    [
      'Continue into the only story',
      [story(1)],
      false,
      'Continue',
      `/stories/${id(1)}`,
    ],
    [
      'My stories for several',
      [story(1), story(2)],
      false,
      'My stories',
      '/stories',
    ],
    [
      'My stories when there are more than were read',
      [story(1)],
      true,
      'My stories',
      '/stories',
    ],
    [
      'My stories when none was read yet and there are more',
      [],
      true,
      'My stories',
      '/stories',
    ],
  ])(
    'STW-2 offers %s, and nothing else',
    (_name, stories, more, name, href) => {
      render(<HomeEntry stories={stories} hasMore={more} />);
      const link = screen.getByRole('link');
      expect(link).toHaveAccessibleName(name);
      expect(link).toHaveAttribute('href', href);
    },
  );

  // Not built, both: Home says Continue for a story in any state.
  it.fails('STW-86 says that the only story is still being written', () => {
    render(
      <HomeEntry
        stories={[story(1, 'Tides', 'being_started')]}
        hasMore={false}
      />,
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      `/stories/${id(1)}`,
    );
    expect(screen.getByRole('link')).not.toHaveAccessibleName(/Continue|Open/);
    expect(document.body).toHaveTextContent(/being (written|started)/i);
  });

  it.fails('STW-86 says that the opening of the only story failed', () => {
    render(
      <HomeEntry
        stories={[story(1, 'Tides', 'opening_failed')]}
        hasMore={false}
      />,
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      `/stories/${id(1)}`,
    );
    expect(screen.getByRole('link')).not.toHaveAccessibleName(/Continue|Open/);
    expect(document.body).toHaveTextContent(/failed/i);
  });

  it('STW-53 shows a title in its own direction', () => {
    render(<HomeEntry stories={[story(1, 'Tides')]} hasMore={false} />);
    expect(screen.getByRole('heading', { name: 'Tides' })).toHaveAttribute(
      'dir',
      'auto',
    );
  });

  it.todo(
    'STW-36 Home offers Resume the draft with no story and a draft; drafts listed apart',
  );
});
