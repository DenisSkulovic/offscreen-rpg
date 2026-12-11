import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as dev from './dev';
import * as ordinary from './ordinary';

vi.mock('@offscreen/story-play-web', () => ({
  NowScreen: ({ storyId }: { storyId: string }) => <p>Now {storyId}</p>,
}));
vi.mock('@offscreen/stories-web', () => ({
  LaunchStatusScreen: ({
    launchId,
    renderFrame,
  }: {
    launchId: string;
    renderFrame?: (storyId: string, screen: ReactNode) => ReactNode;
  }) => {
    const screen = <p>Launch {launchId}</p>;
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

const now = { storyId: 'story-1', userId: 'user', ownerTag: 'owner' };
const launch = { launchId: 'launch-1', userId: 'user', ownerTag: 'owner' };

describe('story hosts', () => {
  it('WEB-21 ordinary shows only the player screens', () => {
    render(
      <>
        <ordinary.StoryHost {...now} />
        <ordinary.LaunchHost {...launch} />
      </>,
    );
    expect(screen.getByText('Now story-1')).toBeInTheDocument();
    expect(screen.getByText('Launch launch-1')).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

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
      'Now story-1',
      'Launch launch-1',
    ]);
  });
});
