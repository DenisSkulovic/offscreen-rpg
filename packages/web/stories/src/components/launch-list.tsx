import Link from 'next/link';
import { Badge } from '@offscreen/design-system';
import type { HomeLaunch } from '@offscreen/story-play/schemas';
import { TEXT_LINK } from './link-styles';
import { PHASE_LABELS } from './phase-label';

/** The launches the server projects as unfinished, in the server's order. */
export function LaunchList({
  launches,
  more,
}: Readonly<{ launches: HomeLaunch[]; more: boolean }>) {
  if (launches.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="unfinished-launches" className="space-y-3">
      <h2 id="unfinished-launches" className="text-lg font-semibold">
        Stories being started
      </h2>
      <ul className="space-y-2">
        {launches.map((launch) => (
          <li
            key={launch.launchId}
            className="flex flex-wrap items-center gap-2"
          >
            <Link
              className={`${TEXT_LINK} min-w-0 [overflow-wrap:anywhere]`}
              href={`/stories/launches/${launch.launchId}`}
            >
              {launch.title}
            </Link>
            <Badge variant="secondary">{PHASE_LABELS[launch.phase]}</Badge>
          </li>
        ))}
      </ul>
      {more ? (
        <p>More stories are being started than are listed here.</p>
      ) : null}
    </section>
  );
}
