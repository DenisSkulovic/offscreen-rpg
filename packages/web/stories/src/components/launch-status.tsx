import Link from 'next/link';
import type { LaunchViewDto } from '@offscreen/story-play/schemas';
import { PRIMARY_LINK, TEXT_LINK } from './link-styles';

/* eslint-disable @typescript-eslint/naming-convention -- the keys are Story Play's launch phases; the Record makes a new phase a type error */
const LABELS: Record<LaunchViewDto['phase'], string> = {
  queued: 'Waiting to start',
  initializing: "Establishing the story's foundations",
  foundation_ready: 'Foundations ready',
  opening: 'Writing the opening',
  ready: 'Your story is ready',
  funding_hold: 'Foundations ready. The opening is waiting for funding.',
  held: 'Foundations ready. Opening has not started.',
  failed_known: 'This story could not be prepared.',
};
/* eslint-enable @typescript-eslint/naming-convention -- end of the phase keys */

export function statusLabel(view: LaunchViewDto): string {
  if (view.phase === 'held' && !view.foundationReady) {
    return "Establishing the story's foundations is on hold.";
  }
  return LABELS[view.phase];
}

/** Only the actions the server offers are rendered. */
export function LaunchStatus({ view }: Readonly<{ view: LaunchViewDto }>) {
  const story = `/stories/${view.storyId}`;
  const { openFirstScene, reviewOpeningCost, retry } = view.actions;
  return (
    <section className="space-y-3">
      {openFirstScene ? (
        <Link className={PRIMARY_LINK} href={story}>
          Open first scene
        </Link>
      ) : null}
      {reviewOpeningCost ? (
        <Link className={PRIMARY_LINK} href={story}>
          Review opening cost
        </Link>
      ) : null}
      {retry ? (
        <Link className={PRIMARY_LINK} href={story}>
          Review retry
        </Link>
      ) : null}
      {view.phase === 'ready' ? (
        <p>
          <Link className={TEXT_LINK} href="/stories/new">
            Create another
          </Link>
        </p>
      ) : null}
    </section>
  );
}
