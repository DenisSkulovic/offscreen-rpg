'use client';
/**
 * Campaign surface composer: Query snapshot projections + command callbacks.
 * Transport ownership stays in api/use-campaign-command; offer path is local.
 */
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import type { CampaignView } from '@offscreen/story-interface/campaign';
import type { SnapshotCompletion } from '@/src/shared/api/story-snapshot-write';
import {
  useCampaignCommand,
  type CampaignAdmission,
} from '../api/use-campaign-command';
import { CampaignActivityPanel } from './campaign-activity';
import { CampaignHistory } from './campaign-history';
import { CampaignOfferPanel } from './campaign-offer';
import { CampaignRecords } from './campaign-records';
import { CampaignStatus } from './campaign-status';
import type { ResolvedPresentation } from '../presentation/types';

type CampaignCommand = ReturnType<typeof useCampaignCommand>;

/** Persistent command feedback; stays visible when the campaign or offer is absent. */
export function CampaignCommandFeedback({
  command,
}: {
  command: CampaignCommand;
}) {
  return (
    <>
      {command.message ? <p role="status">{command.message}</p> : null}
      {command.retry ? (
        <button disabled={command.busy} onClick={() => void command.send()}>
          Retry the same request
        </button>
      ) : null}
    </>
  );
}

/**
 * Presentation only: the parent supplies the persistent command owner. Only the
 * offer panel is keyed by the actual offer id, so its local path resets by
 * remount while the command (and its frozen retry) is untouched.
 */
export function CampaignPlayContent({
  story,
  campaign,
  command,
  presentation = null,
}: {
  story: StorySnapshot;
  campaign: CampaignView;
  command: CampaignCommand;
  presentation?: ResolvedPresentation | null;
}) {
  return (
    <section className="campaign-play" aria-label="Character and activities">
      <CampaignStatus campaign={campaign} />
      <CampaignActivityPanel campaign={campaign} command={command} />
      <CampaignHistory campaign={campaign} />
      <CampaignOfferPanel
        key={campaign.offer?.id ?? 'no-offer'}
        story={story}
        campaign={campaign}
        command={command}
        presentation={presentation}
      />
      <CampaignCommandFeedback command={command} />
      <CampaignRecords campaign={campaign} />
    </section>
  );
}

/** Standalone wrapper owning its own command (inert fixtures, legacy callers). */
export function CampaignPlay({
  story,
  campaign,
  onSnapshot,
  presentation = null,
  admission,
}: {
  story: StorySnapshot;
  campaign: CampaignView;
  onSnapshot: (completion: SnapshotCompletion) => void;
  presentation?: ResolvedPresentation | null;
  admission?: CampaignAdmission;
}) {
  const command = useCampaignCommand(story.id, onSnapshot, admission);
  return (
    <CampaignPlayContent
      story={story}
      campaign={campaign}
      command={command}
      presentation={presentation}
    />
  );
}
