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
});
