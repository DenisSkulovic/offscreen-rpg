import type { StorySummary } from '@offscreen/story-play/schemas';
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

  function expectStanding(
    state: StorySummary['state'],
    words: string,
    action: string,
  ) {
    render(<HomeEntry stories={[story(1, 'Tides', state)]} hasMore={false} />);
    expect(screen.getByText(words)).toBeVisible();
    const link = screen.getByRole('link');
    expect(link).toHaveAccessibleName(action);
    expect(link).toHaveAccessibleDescription(words);
    expect(link).toHaveAttribute('href', `/stories/${id(1)}`);
  }

  it.each([
    [
      'being_started',
      'The first passage is being written.',
      'See how it is going',
    ],
    [
      'opening_failed',
      'The first passage could not be written.',
      'See what happened',
    ],
  ] as const)(
    'STW-86 STW-120 says of the only story that is %s how it stands, and leads to it without Continue',
    expectStanding,
  );

  it.each([
    ['being_set_up', 'The setup is being written.', 'See how it is going'],
    ['setup_failed', 'The setup could not be written.', 'See what happened'],
    ['set_up', 'The setup is ready.', 'See the setup'],
  ] as const)(
    'STW-97 STW-120 says of the only story that is %s how it stands, and leads to it without Continue',
    expectStanding,
  );

  it('STW-147 STW-120 says that the only story has ended, and offers Read it without Continue', () => {
    expectStanding('ended', 'The story has ended.', 'Read it');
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
