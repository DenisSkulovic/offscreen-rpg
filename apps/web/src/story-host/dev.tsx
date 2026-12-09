'use client';

/**
 * The local-development version of `ordinary.tsx`: the same player screens with the
 * developer panels around them. next.config.ts picks it; release builds never import it.
 */
import { LaunchStatusScreen } from '@offscreen/stories-web';
import { NowScreen, type NowScreenProps } from '@offscreen/story-play-web';
import { EmbeddedWorkbench } from '@offscreen/story-workbench-web';
import type { LaunchHostProps } from './ordinary';

export function StoryHost(props: NowScreenProps) {
  return (
    <EmbeddedWorkbench storyId={props.storyId} ownerTag={props.ownerTag}>
      <NowScreen key={props.storyId} {...props} />
    </EmbeddedWorkbench>
  );
}

export function LaunchHost(props: LaunchHostProps) {
  return (
    <LaunchStatusScreen
      {...props}
      renderFrame={(storyId, screen) => (
        <EmbeddedWorkbench storyId={storyId} ownerTag={props.ownerTag}>
          {screen}
        </EmbeddedWorkbench>
      )}
    />
  );
}
