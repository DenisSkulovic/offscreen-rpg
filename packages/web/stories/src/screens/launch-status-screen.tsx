'use client';

import Link from 'next/link';
import { Button } from '@offscreen/design-system';
import { LaunchStatus } from '../components/launch-status';
import { TEXT_LINK } from '../components/link-styles';
import { StoriesPage } from '../components/stories-page';
import { useLaunchStatus } from '../use-launch-status';

export function LaunchStatusScreen(
  props: Readonly<{ launchId: string; userId: string; ownerTag: string }>,
) {
  const { view, error, notAdmitted, premise, checking, check } =
    useLaunchStatus(props);

  return (
    <StoriesPage title="Starting your story">
      {view ? <LaunchStatus view={view} /> : null}
      {notAdmitted ? (
        <div role="alert" className="space-y-2">
          <p>This story was not started and nothing was drawn.</p>
          <Link className={TEXT_LINK} href="/stories/new">
            Start again
          </Link>
        </div>
      ) : error ? (
        <div role="alert" className="space-y-2">
          <p>
            {view
              ? 'This status may be out of date.'
              : 'We do not know yet whether this story started. Do not begin it again.'}
          </p>
          {error.certainAfter ? (
            <p>
              We can be certain after{' '}
              <time dateTime={error.certainAfter}>
                {new Date(error.certainAfter).toLocaleTimeString()}
              </time>
              .
            </p>
          ) : null}
        </div>
      ) : view ? null : (
        <p>Checking</p>
      )}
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
}
