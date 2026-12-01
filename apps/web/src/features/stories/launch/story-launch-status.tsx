'use client';

import type { StoryLaunchStatus as StoryLaunchStatusBody } from '@offscreen/story-interface/story-launch';
import type { ReactNode } from 'react';
import { Action } from '@/src/shared/ui/action';
import { SystemNotice } from '@/src/shared/ui/system-notice';
import { LEGACY_PROMPT_MESSAGE, type StoryLaunchPhase } from './use-story-launch';

function heldMessage(reason: 'policy' | 'authorization' | 'capacity'): string {
  switch (reason) {
    case 'policy':
      return 'This launch is held for policy review. It will not be retried automatically.';
    case 'authorization':
      return 'This launch needs authorization before it can continue.';
    case 'capacity':
      return 'The service is at capacity. Try again later; this launch will not be resent.';
  }
}

function failedMessage(
  reason: 'rejected' | 'not-admitted' | 'unavailable',
): string {
  switch (reason) {
    case 'rejected':
      return 'The launch was rejected and will not be retried.';
    case 'not-admitted':
      return 'The launch was not admitted.';
    case 'unavailable':
      return 'The launch service is unavailable.';
  }
}

function pollingMessage(state: StoryLaunchStatusBody['state']): string {
  switch (state) {
    case 'pending':
      return 'Waiting for the story.';
    case 'preparing':
      return 'Preparing the opening.';
    case 'composing':
      return 'Composing the first scene.';
    default:
      return 'Waiting for the story.';
  }
}

function AttentionNotice({
  status,
  checking,
  onCheckStatus,
}: {
  status: StoryLaunchStatusBody;
  checking: boolean;
  onCheckStatus: () => void;
}) {
  const check = (
    <Action
      kind="button"
      variant="secondary"
      pending={checking}
      onClick={onCheckStatus}
    >
      Check
    </Action>
  );
  if (status.state === 'held') {
    return (
      <SystemNotice tone="attention" label="Launch held" action={check}>
        {heldMessage(status.reason)}
      </SystemNotice>
    );
  }
  if (status.state === 'failed') {
    return (
      <SystemNotice tone="attention" label="Launch failed" action={check}>
        {failedMessage(status.reason)}
      </SystemNotice>
    );
  }
  if (status.state === 'uncertain') {
    return (
      <SystemNotice tone="attention" label="Launch uncertain" action={check}>
        {status.explanation} The launch was not confirmed and will not be sent
        again automatically.
      </SystemNotice>
    );
  }
  return null;
}

function CheckNotice({
  label,
  tone,
  checking,
  onCheckStatus,
  children,
}: {
  label: string;
  tone: 'attention' | 'error';
  checking: boolean;
  onCheckStatus: () => void;
  children: ReactNode;
}) {
  return (
    <div className="story-launch__status">
      <SystemNotice
        tone={tone}
        label={label}
        action={
          <Action
            kind="button"
            variant="secondary"
            pending={checking}
            onClick={onCheckStatus}
          >
            Check
          </Action>
        }
      >
        {children}
      </SystemNotice>
    </div>
  );
}

export function StoryLaunchStatus({
  phase,
  checking,
  onCheckStatus,
  onAcknowledgeReady,
  onCreateAnother,
}: {
  phase: StoryLaunchPhase;
  checking: boolean;
  onCheckStatus: () => void;
  onAcknowledgeReady: () => boolean;
  onCreateAnother: () => void;
}) {
  switch (phase.kind) {
    case 'checking':
      return (
        <div className="story-launch__status" aria-live="polite">
          <SystemNotice tone="neutral" label="Checking launch">
            Checking for an earlier launch…
          </SystemNotice>
        </div>
      );
    case 'unconfirmed':
      return (
        <CheckNotice
          label="Launch unconfirmed"
          tone="attention"
          checking={checking}
          onCheckStatus={onCheckStatus}
        >
          {phase.message}
        </CheckNotice>
      );
    case 'unresolved':
      return (
        <CheckNotice
          label="Launch status unavailable"
          tone="attention"
          checking={checking}
          onCheckStatus={onCheckStatus}
        >
          {phase.message}
        </CheckNotice>
      );
    case 'refused':
      return (
        <CheckNotice
          label="Launch not started"
          tone="error"
          checking={checking}
          onCheckStatus={onCheckStatus}
        >
          {phase.message || LEGACY_PROMPT_MESSAGE}
        </CheckNotice>
      );
    case 'opened':
      return (
        <div className="story-launch__status">
          <SystemNotice
            tone="neutral"
            label="Story opened"
            action={
              <Action
                kind="button"
                variant="secondary"
                onClick={onCreateAnother}
              >
                Create another
              </Action>
            }
          >
            The story was opened.
          </SystemNotice>
        </div>
      );
    case 'idle':
      return (
        <div className="story-launch__status">
          <SystemNotice tone="neutral" label="Launch hint">
            One prompt starts the story.
          </SystemNotice>
        </div>
      );
    case 'submitting':
      return (
        <div className="story-launch__status">
          <SystemNotice tone="neutral" label="Launch submitting">
            Sending the launch request…
          </SystemNotice>
        </div>
      );
    case 'polling':
      return (
        <div className="story-launch__status" aria-live="polite">
          <SystemNotice tone="neutral" label="Launch in progress">
            {pollingMessage(phase.status.state)}
          </SystemNotice>
        </div>
      );
    case 'attention':
      return (
        <div className="story-launch__status">
          <AttentionNotice
            status={phase.status}
            checking={checking}
            onCheckStatus={onCheckStatus}
          />
        </div>
      );
    case 'ready':
      return (
        <div className="story-launch__status">
          <SystemNotice
            tone="success"
            label="Story ready"
            action={
              <>
                <Action
                  kind="link"
                  variant="primary"
                  href={phase.href}
                  prefetch={false}
                  onNavigate={(event) => {
                    if (!onAcknowledgeReady()) {
                      event.preventDefault();
                    }
                  }}
                >
                  Open first scene
                </Action>
                <Action
                  kind="button"
                  variant="secondary"
                  onClick={onCreateAnother}
                >
                  Create another
                </Action>
              </>
            }
          >
            Your story is ready to play.
          </SystemNotice>
        </div>
      );
    case 'needs-input':
      return (
        <div className="story-launch__status">
          <SystemNotice tone="attention" label="Launch needs input">
            {phase.message}
          </SystemNotice>
        </div>
      );
    case 'rejected':
      return (
        <div className="story-launch__status">
          <SystemNotice tone="error" label="Launch rejected">
            {phase.message}
          </SystemNotice>
        </div>
      );
    default:
      return null;
  }
}
