import Link from 'next/link';
import { Button, Checkbox, Label } from '@offscreen/design-system';
import type { CatalogueProfiles } from '@offscreen/story-play/renewal/schemas';
import type { StartOffer } from '@offscreen/story-play/renewal/schemas';
import { formatMicrousd, maximumText } from './money';
import { ProfileSelect } from './profile-select';
import { TEXT_LINK } from './link-styles';
import type { StartOutcome, StartRecord } from '../use-start';

const REFUSALS = new Map<string, string>([
  ['allowance_used_up', 'Your sponsored allowance is not enough for this.'],
  [
    'live_writing_unavailable',
    'Live writing is not available to you right now.',
  ],
  ['writing_unavailable', 'Writing is unavailable right now. Try again soon.'],
  ['writer_busy', 'The Storyteller is busy. Try again in a moment.'],
  [
    'profile_unavailable',
    'That Storyteller is unavailable; choose another or none.',
  ],
  ['experience_unavailable', 'That prepared story is no longer offered.'],
  ['invalid_input', 'Your Story Prompt or choices could not be accepted.'],
]);

function refusalText(
  refused: string,
  until: string | undefined,
  maximum: string | undefined,
): string {
  if (refused === 'maximum_changed') {
    return maximum
      ? `The most this may draw changed to ${formatMicrousd(maximum)}. Nothing was started; start again to agree.`
      : 'The most this may draw changed. Nothing was started.';
  }
  if (refused === 'daily_steps_used_up') {
    return until
      ? `Today's steps are used up. You can continue after ${new Date(until).toLocaleString()}.`
      : "Today's steps are used up.";
  }
  return (
    REFUSALS.get(refused) ?? 'This could not be started. Nothing was started.'
  );
}

/** What the last start says to the participant; an unknown start is shown apart. */
function problemText(outcome: StartOutcome | null): string | null {
  if (outcome === 'storage_unavailable') {
    return 'This browser cannot keep a record of the start, so nothing was sent. Allow site storage and try again.';
  }
  if (outcome === 'never_started') {
    return 'The server has no record of that start, so it was not started. You can begin again.';
  }
  if (typeof outcome === 'object' && outcome !== null) {
    return refusalText(outcome.refused, outcome.until, outcome.maximum);
  }
  return null;
}

/** One alert region whose content changes. */
export function StartProblems({
  outcome,
  unreadable,
}: Readonly<{ outcome: StartOutcome | null; unreadable: boolean }>) {
  const problem = problemText(outcome);
  return (
    <div role="alert">
      {problem ? <p>{problem}</p> : null}
      {unreadable ? (
        <p>
          This tab cannot read its record of an earlier start, so nothing can be
          sent from it. Allow site storage, or close this tab and open the page
          in a new one.
        </p>
      ) : null}
    </div>
  );
}

export function UnresolvedStart({ record }: Readonly<{ record: StartRecord }>) {
  return (
    <div role="alert" className="space-y-1">
      <p>
        We do not know yet whether your last story started. Check it before
        beginning another.
      </p>
      <Link
        className={TEXT_LINK}
        href={`/stories/starts/${encodeURIComponent(record.clientKey)}`}
      >
        Check status
      </Link>
    </div>
  );
}

/** The start control with the maximum the server last reported beside it, in a polite region. */
export function StartControl({
  label,
  maximum,
  scripted,
  sending,
  blocked,
  disabled,
}: Readonly<{
  label: string;
  /** Only what the server reported; absent until it has. */
  maximum: string | null;
  scripted: boolean;
  sending: boolean;
  blocked: boolean;
  disabled: boolean;
}>) {
  let text = '';
  if (sending) {
    text = 'Starting your story.';
  } else if (maximum !== null) {
    text = maximumText(maximum, scripted);
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="submit"
        aria-describedby="start-cost"
        disabled={disabled || sending || blocked}
      >
        {label}
      </Button>
      <p id="start-cost" role="status" className="text-sm">
        {text}
      </p>
    </div>
  );
}

/** A developer option the server reports as a capability. */
export function DeveloperOption({
  id,
  label,
  checked,
  onChange,
}: Readonly<{
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => {
          onChange(next);
        }}
      />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

/** The Storyteller choice; without one, the server's default writes. */
export function StorytellerField({
  profiles,
  failed,
  value,
  onChange,
}: Readonly<{
  profiles: CatalogueProfiles | undefined;
  failed: boolean;
  value: string;
  onChange: (profileId: string) => void;
}>) {
  if (profiles) {
    return (
      <ProfileSelect profiles={profiles} value={value} onChange={onChange} />
    );
  }
  return (
    <p className="text-sm">
      {failed
        ? 'Storytellers could not be read. The default storyteller will write your story.'
        : 'Loading storytellers'}
    </p>
  );
}

/** Why the start would be refused now, as the offer reports it. */
export function blockedText(blocked: NonNullable<StartOffer['blocked']>) {
  if (typeof blocked === 'object') {
    return `Today's steps are used up. You can continue after ${new Date(blocked.until).toLocaleString()}.`;
  }
  return blocked === 'writer_busy'
    ? 'The Storyteller is busy. Try again in a moment.'
    : 'Live writing is not available to you right now.';
}
