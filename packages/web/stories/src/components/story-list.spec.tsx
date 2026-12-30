import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { id, story } from '../../test/fixtures/api';
import { StoryList } from './story-list';

describe('StoryList', () => {
  it('STW-6 STW-53 titles each story in its own direction, names the profile that writes it and opens it', () => {
    render(
      <StoryList
        onRename={() => undefined}
        title="Yours"
        stories={[{ ...story(1, 'Tides'), profileName: 'Noir' }]}
      />,
    );
    const list = within(screen.getByRole('region', { name: 'Yours' }));
    expect(list.getByRole('heading', { name: 'Tides' })).toHaveAttribute(
      'dir',
      'auto',
    );
    expect(list.getByText('Noir')).toBeVisible();
    expect(list.getByRole('link', { name: 'Open Tides' })).toHaveAttribute(
      'href',
      `/stories/${id(1)}`,
    );
  });

  it('STW-9 says that an opening failed, and that opening the story leads to the retry', () => {
    render(
      <StoryList
        onRename={() => undefined}
        title="Yours"
        stories={[story(1, 'Tides', 'opening_failed')]}
      />,
    );
    expect(
      screen.getByText(
        'The first passage could not be written. Open the story to try again.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Tides' })).toBeVisible();
  });

  it('STW-38 STW-120 says that an ended story has ended, and calls its action Read', () => {
    render(
      <StoryList
        onRename={() => undefined}
        title="Yours"
        stories={[story(1, 'Tides', 'ended')]}
      />,
    );
    const link = screen.getByRole('link', { name: 'Read Tides' });
    expect(link).toHaveTextContent('Read');
    expect(link).toHaveAttribute('href', `/stories/${id(1)}`);
    expect(link).toHaveAccessibleDescription('The story has ended.');
    expect(
      screen.queryByRole('link', { name: 'Open Tides' }),
    ).not.toBeInTheDocument();
  });

  it('STW-9 shows no titled list without stories', () => {
    const { container } = render(
      <StoryList onRename={() => undefined} title="Yours" stories={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it.todo(
    'STW-10 each story shows its premise, situation, waiting state and last participation',
  );
});
