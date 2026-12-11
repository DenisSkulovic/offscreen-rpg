'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { LaunchViewDto } from '@offscreen/story-play/schemas';
import { Button } from '@offscreen/design-system';
import { LaunchStatus, statusLabel } from '../components/launch-status';
import { TEXT_LINK } from '../components/link-styles';
import { StoriesPage } from '../components/stories-page';
import { useLaunchStatus } from '../use-launch-status';

/** The polite announcement: the server's status, or that a check is under way. */
function announcementOf(
  view: LaunchViewDto | undefined,
  checking: boolean,
): string {
  if (view) {
    return statusLabel(view);
  }
  return checking ? 'Checking whether your story started.' : '';
}

/** A start whose outcome is not known: never shown as started or failed. */
function Uncertain({
  stale,
  certainAfter,
}: Readonly<{ stale: boolean; certainAfter: string | undefined }>) {
  return (
    <div role="alert" className="space-y-2">
      <p>
        {stale
          ? 'This status may be out of date.'
          : 'We do not know yet whether this story started. Do not begin it again.'}
      </p>
      {certainAfter ? (
        <p>
          We can be certain after{' '}
          <time dateTime={certainAfter}>
            {new Date(certainAfter).toLocaleTimeString()}
          </time>
          .
        </p>
      ) : null}
    </div>
  );
}

export function LaunchStatusScreen({
  renderFrame,
  ...props
}: Readonly<{
  launchId: string;
  ownerTag: string;
  /**
   * Lets the host put something around this screen. `storyId` is undefined until the
   * launch status names the story. Pass it from a client component only.
   */
  renderFrame?: (storyId: string | undefined, screen: ReactNode) => ReactNode;
}>) {
  const { view, error, notAdmitted, certainAfter, premise, checking, check } =
    useLaunchStatus(props);

  const screen = (
    <StoriesPage title="Starting your story">
      {/* One polite region whose text changes; an acknowledged start is not announced as started. */}
      <p role="status" className="text-lg">
        {announcementOf(view, checking && !notAdmitted)}
      </p>
      {view ? <LaunchStatus view={view} /> : null}
      {notAdmitted ? (
        <div role="alert" className="space-y-2">
          <p>This story was not started and nothing was drawn.</p>
          <Link className={TEXT_LINK} href="/stories/new">
            Start again
          </Link>
        </div>
      ) : null}
      {error && !notAdmitted ? (
        <Uncertain stale={view !== undefined} certainAfter={certainAfter} />
      ) : null}
      {!view && premise !== undefined ? (
        <section aria-label="Your premise">
          <h2 className="font-medium">Your premise</h2>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {premise}
          </p>
        </section>
      ) : null}
      {!notAdmitted && (error || view?.actions.checkStatus) ? (
        <Button type="button" disabled={checking} onClick={check}>
          Check status
        </Button>
      ) : null}
    </StoriesPage>
  );
  return renderFrame ? renderFrame(view?.storyId, screen) : screen;
}
