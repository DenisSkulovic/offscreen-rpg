import { cleanup, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as dev from './dev';
import type * as ordinary from './ordinary';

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
vi.mock('@offscreen/story-workbench-web', () => ({
  EmbeddedWorkbench: ({
    storyId,
    ownerTag,
    children,
  }: {
    storyId: string;
    ownerTag: string;
    children: ReactNode;
  }) => (
    <section aria-label={`panels for ${storyId} of ${ownerTag}`}>
      {children}
    </section>
  ),
}));

// The type check fails if `dev.tsx` stops offering what the pages import.
const devHosts: typeof ordinary = dev;

const now = { storyId: 'story-1', ownerTag: 'owner' };
const launch = { clientKey: 'start-1', ownerTag: 'owner' };

describe('developer story host', () => {
  afterEach(cleanup);

  it('WEB-21 dev puts the panels around the same screens', () => {
    render(
      <>
        <devHosts.StoryHost {...now} />
        <devHosts.LaunchHost {...launch} />
      </>,
    );
    const frames = screen.getAllByRole('region', {
      name: 'panels for story-1 of owner',
    });
    expect(frames.map((frame) => frame.textContent)).toEqual([
      'Now story-1 of owner',
      'Start start-1 of owner',
    ]);
  });

  it('WEB-21 opens another story as a new screen', () => {
    const { rerender } = render(<devHosts.StoryHost {...now} />);
    rerender(<devHosts.StoryHost {...now} storyId="story-2" />);
    expect(screen.getByText('Now story-2 of owner')).toBeInTheDocument();
  });
});
