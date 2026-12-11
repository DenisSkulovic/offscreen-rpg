import Link from 'next/link';
import { Button, Checkbox, Label } from '@offscreen/design-system';
import type {
  CatalogueProfiles,
  LaunchQuoteResponse,
} from '@offscreen/story-play/schemas';
import type { LaunchOutcome, LaunchRecord } from '../use-launch';
import { TEXT_LINK } from './link-styles';
import { quoteText } from './money';
import { ProfileSelect } from './profile-select';

const REFUSALS = new Map<string, string>([
  [
    'insufficient_allowance',
    'Your sponsored allowance is not enough for this.',
  ],
  ['selection_stale', 'One of your choices has changed. Reload the choices.'],
  ['quote_expired', 'The cost expired. Begin again to ask for it again.'],
  [
    'default_profile_unavailable',
    'The default storyteller is unavailable; choose one to continue.',
  ],
  ['premise_too_long', 'Your Story Prompt is too long.'],
]);
const refusalText = (code: string) =>
  REFUSALS.get(code) ?? 'This could not be started. Nothing was sent twice.';

/** What the last start or quote says to the participant; an unknown start is shown apart. */
function problemText(
  outcome: LaunchOutcome | null,
  quoteRefused: string | null,
): string | null {
  if (outcome === 'storage_unavailable') {
    return 'This browser cannot keep a record of the start, so nothing was sent. Allow site storage and try again.';
  }
  if (typeof outcome === 'object' && outcome !== null) {
    return refusalText(outcome.refused);
  }
  return quoteRefused ? refusalText(quoteRefused) : null;
}

/** One alert region whose content changes. */
export function StartProblems({
  outcome,
  quoteRefused,
  unreadable,
}: Readonly<{
  outcome: LaunchOutcome | null;
  quoteRefused: string | null;
  unreadable: boolean;
}>) {
  const problem = problemText(outcome, quoteRefused);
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

export function UnresolvedStart({
  record,
}: Readonly<{ record: LaunchRecord }>) {
  return (
    <div role="alert" className="space-y-1">
      <p>
        We do not know yet whether your last story started. Check it before
        beginning another.
      </p>
      <Link className={TEXT_LINK} href={`/stories/launches/${record.launchId}`}>
        Check status
      </Link>
    </div>
  );
}

function costText(
  sending: boolean,
  shown: LaunchQuoteResponse | null,
  reading: boolean,
): string {
  if (sending) {
    return 'Starting your story.';
  }
  if (shown) {
    return quoteText(shown);
  }
  return reading ? 'Reading the cost.' : '';
}

/** The start control with the maximum it may draw beside it, in a polite region. */
export function StartControl({
  label,
  shown,
  reading,
  sending,
  blocked,
}: Readonly<{
  label: string;
  shown: LaunchQuoteResponse | null;
  reading: boolean;
  sending: boolean;
  blocked: boolean;
}>) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="submit"
        aria-describedby="start-cost"
        disabled={!shown || sending || blocked}
      >
        {label}
      </Button>
      <p id="start-cost" role="status" className="text-sm">
        {costText(sending, shown, reading)}
      </p>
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
