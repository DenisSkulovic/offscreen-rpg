'use client';
import { useCampaignCommand } from './api/use-campaign-command';
import {
  CampaignCommandFeedback,
  CampaignPlayContent,
} from './ui/campaign-play';
import {
  CampaignSettingsContent,
  useCampaignSettingsCustody,
  type CampaignSettingsCustody,
} from './campaign-settings';
import { StoryHistoryContent, useStoryHistoryCustody } from './history';
import { resolveLivePresentation } from './model/live-presentation';
import { resolutionMessage, stageStatusLabel } from './model/play-status';
import {
  ResolutionRecoveryContent,
  useResolutionRecovery,
} from './resolution-recovery';
import { useControlCommand } from './use-control-command';
import { useResolutionCommand } from './use-resolution-command';
import { useStoryLiveUpdates } from './use-story-live-updates';
import { JourneyTimingNotice } from './ui/journey-timing-notice';
import { PlayerStoryFrame } from './ui/player-story-frame';
import { resolvePlayerPaint } from './ui/player-paint';
import { Action } from '@/src/shared/ui/action';
import { SystemNotice } from '@/src/shared/ui/system-notice';

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { SessionRefresh } from '@/src/features/session/session-refresh';
import { classifyReadRecovery } from '@/src/features/recovery/read-error';
import { RouteRecoveryPanel } from '@/src/features/recovery/route-recovery';
import { playStorySnapshotQueryOptions } from '@/src/shared/api/story-snapshot-query';
import {
  writeStorySnapshot,
  type SnapshotCompletion,
} from '@/src/shared/api/story-snapshot-write';
import {
  assertAdmission,
  captureResourceGate,
  recoverResource,
  useResourceGate,
  type PlayAdmission,
  type ResourceRef,
} from '@/src/shared/api/resource-read-authority';
import { useWebOwner } from '@/src/shared/api/web-owner';
import { isActivityActive } from './model/campaign-projections';
import type { ResolvedPresentation } from './presentation/types';

function subscribeOnline(onStoreChange: () => void) {
  window.addEventListener('online', onStoreChange);
  window.addEventListener('offline', onStoreChange);
  return () => {
    window.removeEventListener('online', onStoreChange);
    window.removeEventListener('offline', onStoreChange);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

function getOnlineServerSnapshot() {
  return true;
}

function journeyAction(waiting: NonNullable<StorySnapshot['waiting']>) {
  if (waiting.remainingMs === null) {
    return 'pause' as const;
  }
  return 'resume' as const;
}

type PlayMode = 'now' | 'journal';

function readMode(): PlayMode {
  return typeof window !== 'undefined' &&
    window.location.hash === '#story-journal'
    ? 'journal'
    : 'now';
}

function subscribeMode(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

const closedAdmission: PlayAdmission = {
  root: null,
  isCurrentMode: () => false,
};

function playTechnicalDetails(scene: StorySnapshot) {
  return (
    <details>
      <summary>Technical details</summary>
      <dl>
        {scene.usage ? (
          <>
            <dt>Settled model usage (USD)</dt>
            <dd>
              {(Number(scene.usage.settledMicrousd) / 1000000).toFixed(6)}
            </dd>
            <dt>Reserved pending usage (USD)</dt>
            <dd>
              {(Number(scene.usage.reservedMicrousd) / 1000000).toFixed(6)}
            </dd>
          </>
        ) : null}
        <dt>Story ID</dt>
        <dd>{scene.id}</dd>
        <dt>Revision</dt>
        <dd>{scene.revision}</dd>
        <dt>Passage ID</dt>
        <dd>{scene.current.id}</dd>
      </dl>
    </details>
  );
}

function playFrameDetails(args: {
  viewerId: string;
  scene: StorySnapshot;
  onSnapshot: (completion: SnapshotCompletion) => void;
  settings: CampaignSettingsCustody;
}) {
  const { viewerId, scene, onSnapshot, settings } = args;
  return (
    <>
      {scene.campaign ? (
        <section aria-label="Story settings">
          <h2 className="story-frame__threshold-heading">Settings</h2>
          <CampaignSettingsContent
            viewerId={viewerId}
            story={scene}
            campaign={scene.campaign}
            onSnapshot={onSnapshot}
            custody={settings}
          />
        </section>
      ) : null}
      {playTechnicalDetails(scene)}
    </>
  );
}

type PlayStageExtrasProps = {
  scene: StorySnapshot;
  waiting: StorySnapshot['waiting'];
  pending: boolean;
  control: Pick<
    ReturnType<typeof useControlCommand>,
    'hasFrozen' | 'submit' | 'canRetrySame' | 'retryFrozen'
  >;
  resolution: Pick<
    ReturnType<typeof useResolutionCommand>,
    'canRetrySame' | 'retryFrozen' | 'envelope'
  >;
  /** Read-only Check saved choice, already guarded by the rendered Now admission. */
  checkSavedChoice: () => void;
  campaignCommand: ReturnType<typeof useCampaignCommand>;
  recovery: ReturnType<typeof useResolutionRecovery>;
  status: ReturnType<typeof resolutionMessage> | string | null | undefined;
  showRefreshRecovery: boolean;
  online: boolean;
  snapshotPaused: boolean;
  snapshotFetching: boolean;
  refetchSnapshot: () => void;
  campaignSurface: boolean;
  presentation: ResolvedPresentation | null;
};

function playStageExtras(props: PlayStageExtrasProps) {
  const {
    scene,
    waiting,
    pending,
    control,
    resolution,
    checkSavedChoice,
    campaignCommand,
    recovery,
    status,
    showRefreshRecovery,
    online,
    snapshotPaused,
    snapshotFetching,
    refetchSnapshot,
    campaignSurface,
    presentation,
  } = props;

  return (
    <>
      {waiting ? (
        <JourneyTimingNotice
          waiting={waiting}
          disabled={pending || control.hasFrozen}
          onControl={() =>
            control.submit({
              intervalId: scene.current.id,
              expectedControlRevision: waiting.controlRevision,
              action: journeyAction(waiting),
            })
          }
        />
      ) : null}
      {control.canRetrySame ? (
        <button
          className="story-frame__intention"
          disabled={pending}
          type="button"
          onClick={() => control.retryFrozen()}
        >
          Retry control
        </button>
      ) : null}
      {resolution.envelope ? (
        <button
          className="story-frame__intention"
          disabled={pending}
          type="button"
          onClick={checkSavedChoice}
        >
          Check saved choice
        </button>
      ) : null}
      {resolution.canRetrySame ? (
        <button
          className="story-frame__intention"
          disabled={pending}
          type="button"
          onClick={() => resolution.retryFrozen()}
        >
          Retry the same choice
        </button>
      ) : null}
      {status ? (
        <p className="story-frame__stage-status" role="status">
          {status}
        </p>
      ) : null}
      {showRefreshRecovery ? (
        <SystemNotice
          tone="attention"
          label="Snapshot refresh"
          action={
            <Action
              kind="button"
              variant="quiet"
              pending={snapshotFetching}
              disabled={!online}
              onClick={() => {
                void refetchSnapshot();
              }}
            >
              Refresh scene
            </Action>
          }
        >
          {!online || snapshotPaused
            ? 'Offline — last update may be stale. Refresh does not send a command.'
            : 'Last update failed. Refresh does not send a command.'}
        </SystemNotice>
      ) : null}
      <ResolutionRecoveryContent story={scene} recovery={recovery} />
      {campaignSurface ? (
        <div className="story-frame__threshold">
          <CampaignPlayContent
            story={scene}
            campaign={scene.campaign!}
            command={campaignCommand}
            presentation={presentation}
          />
        </div>
      ) : (
        <CampaignCommandFeedback command={campaignCommand} />
      )}
    </>
  );
}

export function PlayScene({
  viewerId,
  storyId,
}: {
  viewerId: string;
  storyId: string;
}) {
  const queryClient = useQueryClient();
  const owner = useWebOwner();
  const online = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getOnlineServerSnapshot,
  );
  const liveUpdates = useStoryLiveUpdates({ viewerId, storyId });
  // Private shell is gated while suspended/retired, so capture occurs only for an active activation.
  const capture = owner.renderCapture;
  const {
    data: story,
    error: snapshotError,
    isError: snapshotReadFailed,
    isFetching: snapshotFetching,
    isPaused: snapshotPaused,
    isPending: snapshotPending,
    refetch: refetchSnapshot,
  } = useQuery(
    playStorySnapshotQueryOptions(capture, viewerId, storyId, {
      liveStreamHealthy: liveUpdates.healthy,
    }),
  );

  // Root gate and story-local mode generation (SURFACES B, READ-AUTHORITY D).
  const rootRef = useMemo<ResourceRef>(
    () => ({ viewerId, storyId, kind: 'snapshot' }),
    [viewerId, storyId],
  );
  const rootGate = useResourceGate(queryClient, rootRef);
  const mode = useSyncExternalStore(subscribeMode, readMode, () => 'now');
  const modeRef = useRef<PlayMode>(readMode());
  const modeGenRef = useRef(0);
  const mountedRef = useRef(true);
  const storyRefLive = useRef(storyId);
  storyRefLive.current = storyId;

  /** Synchronous read of the native hash; increments on each actual transition. */
  const syncMode = useRef(() => {
    const now = readMode();
    if (now !== modeRef.current) {
      modeRef.current = now;
      modeGenRef.current += 1;
    }
    return now;
  }).current;

  useEffect(() => {
    mountedRef.current = true;
    syncMode();
    window.addEventListener('hashchange', syncMode);
    window.addEventListener('popstate', syncMode);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('hashchange', syncMode);
      window.removeEventListener('popstate', syncMode);
    };
  }, [syncMode]);

  const rootToken = useMemo(
    () =>
      rootGate.refused
        ? null
        : captureResourceGate(queryClient, rootRef, capture),
    // The barrier is part of the exact rendered token identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, rootRef, capture, rootGate.refused, rootGate.barrier],
  );
  const renderedGen = modeGenRef.current;
  const admissionFor = (wanted: PlayMode): PlayAdmission => ({
    root: rootToken,
    isCurrentMode: () =>
      mountedRef.current &&
      storyRefLive.current === storyId &&
      syncMode() === wanted &&
      modeGenRef.current === renderedGen,
  });
  const nowAdmission = admissionFor('now');
  const journalAdmission = admissionFor('journal');

  function acceptSnapshot(completion: SnapshotCompletion) {
    writeStorySnapshot(
      queryClient,
      {
        viewerId,
        storyId,
        capture: completion.capture,
        requestEpoch: completion.requestEpoch,
        ...(completion.source ? { source: completion.source } : {}),
      },
      completion.snapshot,
    );
  }

  // Every command owner is hoisted above the neutral refusal return.
  const resolution = useResolutionCommand({
    viewerId,
    storyId,
    admission: nowAdmission,
  });
  const control = useControlCommand({
    viewerId,
    storyId,
    admission: nowAdmission,
  });
  const campaignCommand = useCampaignCommand(storyId, acceptSnapshot, {
    viewerId,
    gate: nowAdmission,
  });
  const settings = useCampaignSettingsCustody(
    viewerId,
    storyId,
    acceptSnapshot,
    nowAdmission,
  );
  const recovery = useResolutionRecovery({
    viewerId,
    storyId,
    onSnapshot: acceptSnapshot,
    admission: nowAdmission,
  });
  const historyCustody = useStoryHistoryCustody(viewerId, storyId);

  const offer = story?.current.interaction ?? null;
  const waiting = story?.waiting ?? null;
  const isResolving = story?.resolution != null;
  const canChoose =
    story?.canRespond === true &&
    offer !== null &&
    !isResolving &&
    !resolution.envelope;
  const showRefreshRecovery =
    story != null && (snapshotReadFailed || !online || snapshotPaused);

  // An open authorized snapshot without a resolution triggers a receipt check;
  // the receipt, not this trigger, is the only settlement proof.
  const { intentStatus, checkReceiptAfterSnapshot } = resolution;
  const authorizedViewVersion =
    !rootGate.refused && story && story.resolution == null
      ? story.viewVersion
      : null;
  useEffect(() => {
    if (authorizedViewVersion !== null && intentStatus === 'admitted') {
      checkReceiptAfterSnapshot(authorizedViewVersion);
    }
  }, [
    authorizedViewVersion,
    intentStatus,
    rootGate.barrier,
    checkReceiptAfterSnapshot,
  ]);

  if (rootGate.refused) {
    // Neutral Check: no story data, settings or Journal; controllers stay mounted above.
    return (
      <main className="story-frame">
        <p className="story-frame__stage-status" role="status">
          This saved scene could not be confirmed as current.
        </p>
        <button
          type="button"
          onClick={() => {
            if (!capture) return;
            void recoverResource(queryClient, rootRef, capture, (options) =>
              refetchSnapshot(options),
            );
          }}
        >
          Check
        </button>
      </main>
    );
  }

  if (!story) {
    if (snapshotReadFailed) {
      const { kind } = classifyReadRecovery(snapshotError);
      return (
        <RouteRecoveryPanel
          kind={kind}
          resource="story"
          onRetry={() => {
            void refetchSnapshot();
          }}
        />
      );
    }
    return (
      <main className="story-frame">
        <p className="story-frame__stage-status" role="status">
          {snapshotPending || snapshotFetching
            ? 'Loading the saved scene…'
            : 'The saved scene is not available yet.'}
        </p>
      </main>
    );
  }

  const scene = story;
  const pending = resolution.pending || control.pending;
  const status = resolution.error || control.error || resolutionMessage(scene);
  const campaignSurface =
    scene.campaign &&
    (scene.campaign.offer != null || isActivityActive(scene.campaign.activity));
  const legacyOffer = offer && !scene.campaign?.offer ? offer : null;
  // The snapshot carries no story title; a neutral label, never an inferred Storyteller.
  const storyLabel = 'Current story';
  const situationLabel = scene.campaign?.worldTime.label ?? null;
  const paint = resolvePlayerPaint(resolveLivePresentation(scene));

  const checkSavedChoice = () => {
    try {
      assertAdmission(queryClient, nowAdmission);
    } catch {
      return;
    }
    void resolution.checkSavedChoice();
  };

  return (
    <>
      <SessionRefresh />
      <PlayerStoryFrame
        storyId={scene.id}
        passageId={scene.current.id}
        paint={paint}
        storyLabel={storyLabel}
        situationLabel={situationLabel}
        statusLabel={stageStatusLabel(scene, canChoose)}
        passageTitle={scene.current.content.title}
        interactionId={offer?.id}
        paragraphs={scene.current.content.paragraphs}
        renderJournal={(active) => (
          <StoryHistoryContent
            viewerId={viewerId}
            storyId={scene.id}
            custody={historyCustody}
            admission={
              active && mode === 'journal' ? journalAdmission : closedAdmission
            }
          />
        )}
        thresholdHeading={offer?.specification.prompt || 'What will you do?'}
        intentions={
          legacyOffer
            ? legacyOffer.specification.options.map((option) => ({
                id: option.id,
                label: option.label,
                support: [option.description, option.risk]
                  .filter(Boolean)
                  .join(' · '),
              }))
            : []
        }
        intentionsDisabled={pending || !canChoose}
        onIntentionSelect={
          legacyOffer
            ? (optionId) => {
                if (!canChoose || pending) {
                  return;
                }
                void resolution.submitChoice({
                  expectedRevision: scene.revision,
                  interactionId: legacyOffer.id,
                  optionId,
                });
              }
            : undefined
        }
        stageExtras={playStageExtras({
          scene,
          waiting,
          pending,
          control,
          resolution,
          checkSavedChoice,
          campaignCommand,
          recovery,
          status,
          showRefreshRecovery,
          online,
          snapshotPaused,
          snapshotFetching,
          refetchSnapshot: () => {
            void refetchSnapshot();
          },
          campaignSurface: Boolean(campaignSurface),
          presentation: paint.presentation,
        })}
        details={playFrameDetails({
          viewerId,
          scene,
          onSnapshot: acceptSnapshot,
          settings,
        })}
      />
    </>
  );
}
