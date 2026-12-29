/**
 * What the Now and launch pages show: the player screen and nothing else. Local
 * development can swap this file for `dev.tsx` (see next.config.ts), so both export the
 * same names with the same props.
 */
import { LaunchStatusScreen } from '@offscreen/stories-web';
import { NowScreen, type NowScreenProps } from '@offscreen/story-play-web';

export interface LaunchHostProps {
  clientKey: string;
  ownerTag: string;
  accountTag: string;
}

export function StoryHost(props: NowScreenProps) {
  return <NowScreen key={props.storyId} {...props} />;
}

export function LaunchHost(props: LaunchHostProps) {
  return <LaunchStatusScreen {...props} />;
}
