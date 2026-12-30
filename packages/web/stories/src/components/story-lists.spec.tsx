import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { OWNER_TAG, story } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { StoryLists } from './story-lists';

describe('StoryLists', () => {
  it('STW-9 STW-110 lists those being started apart, and opens the window for the story that was asked', async () => {
    renderScoped(
      <StoryLists
        ownerTag={OWNER_TAG}
        stories={[
          { ...story(1, 'Tides'), mayRename: true },
          story(2, 'Bells', 'being_started'),
        ]}
      />,
    );
    expect(
      screen.getByRole('region', { name: 'Stories being started' }),
    ).toHaveTextContent('Bells');
    await userEvent.click(screen.getByRole('button', { name: 'Rename Tides' }));
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue(
      'Tides',
    );
  });

  it('STW-38 lists ended stories apart from those that can be continued', () => {
    renderScoped(
      <StoryLists
        ownerTag={OWNER_TAG}
        stories={[story(1, 'Tides'), story(2, 'Bells', 'ended')]}
      />,
    );
    const continued = screen.getByRole('region', { name: 'Your stories' });
    const ended = screen.getByRole('region', { name: 'Ended stories' });
    expect(continued).not.toHaveTextContent('Bells');
    expect(ended).toHaveTextContent('Bells');
    expect(ended).not.toHaveTextContent('Tides');
  });
});
