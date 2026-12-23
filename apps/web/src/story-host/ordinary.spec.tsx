import { cleanup, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LaunchHost, StoryHost } from './ordinary';

vi.mock('@offscreen/story-play-web', () => ({
  NowScreen: (props: { storyId: string; ownerTag: string }) => {
    // What a mounted screen holds of the story it was opened with.
    const [opened] = useState(props.storyId);
    return (
      <p>
        Now {opened} of {props.ownerTag}
      </p>
    );
  },
}));
vi.mock('@offscreen/stories-web', () => ({
  LaunchStatusScreen: ({
    clientKey,
    ownerTag,
    renderFrame,
  }: {
    clientKey: string;
    ownerTag: string;
    renderFrame?: (storyId: string, screen: ReactNode) => ReactNode;
  }) => {
    const screen = (
      <p>
        Start {clientKey} of {ownerTag}
      </p>
    );
    return renderFrame ? renderFrame('story-1', screen) : screen;
  },
}));

const now = { storyId: 'story-1', ownerTag: 'owner' };
const launch = { clientKey: 'start-1', ownerTag: 'owner' };

describe('ordinary story host', () => {
  afterEach(cleanup);

  it('WEB-21 ordinary shows only the player screens', () => {
    render(
      <>
        <StoryHost {...now} />
        <LaunchHost {...launch} />
      </>,
    );
    expect(screen.getByText('Now story-1 of owner')).toBeInTheDocument();
    expect(screen.getByText('Start start-1 of owner')).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('WEB-21 opens another story as a new screen', () => {
    const { rerender } = render(<StoryHost {...now} />);
    rerender(<StoryHost {...now} storyId="story-2" />);
    expect(screen.getByText('Now story-2 of owner')).toBeInTheDocument();
  });
});
