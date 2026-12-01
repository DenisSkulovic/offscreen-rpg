'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { matchLegacyChoice } from '../presentation/resolve';
import { DecisionGroup } from './decision-group';
import { NarrativeFlow } from './narrative-flow';
import { NarrativePassage } from './narrative-passage';
import type { PlayerPaint } from './player-paint';
import type { StoryFrameIntention } from './story-frame';
import './story-frame.css';
import './player-story-frame.css';

export type PlayerStoryFrameProps = {
  storyId: string;
  passageId: string;
  paint: PlayerPaint;
  storyLabel: string;
  situationLabel?: string | null | undefined;
  statusLabel?: string | null | undefined;
  passageTitle?: string | null | undefined;
  paragraphs: readonly string[];
  memory?: string | null | undefined;
  intentions?: readonly StoryFrameIntention[] | undefined;
  thresholdHeading?: string | undefined;
  interactionId?: string | undefined;
  intentionsDisabled?: boolean | undefined;
  onIntentionSelect?: ((id: string) => void) | undefined;
  stageExtras?: ReactNode | undefined;
  details?: ReactNode | undefined;
  /** Neutral Journal body; the frame never owns its data. */
  renderJournal: (active: boolean) => ReactNode;
};

const NOW_HASH = '#story-frame-now';
const JOURNAL_HASH = '#story-journal';

function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

function useReaderMode(): 'now' | 'journal' {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => '',
  );
  return hash === JOURNAL_HASH ? 'journal' : 'now';
}

/**
 * Reader frame. Presentation only: no Query or command owner. Both panels stay
 * mounted; the inactive one is hidden and inert.
 */
export function PlayerStoryFrame({
  storyId,
  passageId,
  paint,
  storyLabel,
  situationLabel = null,
  statusLabel = null,
  passageTitle = null,
  paragraphs,
  memory = null,
  intentions = [],
  thresholdHeading = 'What will you do?',
  interactionId,
  intentionsDisabled = false,
  onIntentionSelect,
  stageExtras = null,
  details = null,
  renderJournal,
}: PlayerStoryFrameProps) {
  const mode = useReaderMode();
  const presentation = paint.presentation;
  const identity = `${storyId}:${passageId}`;

  const nowHeadingRef = useRef<HTMLHeadingElement>(null);
  const nowPanelRef = useRef<HTMLDivElement>(null);
  const journalHeadingRef = useRef<HTMLHeadingElement>(null);
  const explicitSwitch = useRef(false);
  const modeRef = useRef(mode);
  const accepted = useRef({ storyId, passageId });
  const [unread, setUnread] = useState(false);
  const [fadeIdentity, setFadeIdentity] = useState<string | null>(null);

  // Accepted identity per mounted story; same-id refetch is not an arrival.
  useEffect(() => {
    const prior = accepted.current;
    if (prior.storyId !== storyId) {
      accepted.current = { storyId, passageId };
      setUnread(false);
      setFadeIdentity(null);
      return;
    }
    if (prior.passageId === passageId) return;
    accepted.current = { storyId, passageId };
    setUnread(true);
    setFadeIdentity(`${storyId}:${passageId}`);
  }, [storyId, passageId]);

  const focusNowHeading = useCallback(() => {
    (nowHeadingRef.current ?? nowPanelRef.current)?.focus();
  }, []);

  // Explicit switch focuses the selected heading; back/forward never does.
  useEffect(() => {
    if (modeRef.current === mode) return;
    modeRef.current = mode;
    const explicit = explicitSwitch.current;
    explicitSwitch.current = false;
    if (!explicit) return;
    // A same-document anchor activation ends with the browser's fragment steps,
    // which unfocus the previous element when the target is not focusable. Apply
    // our heading focus after them (a real-browser order, absent in jsdom).
    const timer = window.setTimeout(() => {
      if (mode === 'journal') journalHeadingRef.current?.focus();
      else focusNowHeading();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [mode, focusNowHeading]);

  // Focus fallback only when the focused choice was removed and focus has not moved.
  const focusedChoice = useRef<HTMLElement | null>(null);
  const choiceSignature = intentions.map((item) => item.id).join('\u0000');
  useLayoutEffect(() => {
    const el = focusedChoice.current;
    if (!el || el.isConnected) return;
    focusedChoice.current = null;
    const active = document.activeElement;
    if (mode !== 'now') return;
    if (active && active !== document.body) return;
    focusNowHeading();
  }, [choiceSignature, mode, focusNowHeading]);

  function readNewPassage() {
    setUnread(false);
    if (window.location.hash === JOURNAL_HASH) {
      explicitSwitch.current = true;
      window.location.hash = NOW_HASH;
    }
    focusNowHeading();
    nowHeadingRef.current?.scrollIntoView?.({ block: 'start' });
  }

  function markExplicit() {
    explicitSwitch.current = true;
  }

  const showSituation = Boolean(situationLabel || statusLabel);
  const nowActive = mode === 'now';
  const treatmentFor = (id: string) =>
    presentation && interactionId
      ? matchLegacyChoice(presentation, interactionId, id)
      : undefined;
  const inlineMedia =
    presentation?.media.filter((item) => item.slot.kind !== 'backdrop') ?? [];

  return (
    <div
      className="player-story-frame"
      data-surface-mode={paint.surfaceMode}
      data-lighting={presentation?.lighting}
      data-texture={presentation?.texture}
      style={paint.style}
    >
      <header className="player-story-frame__head">
        <p className="player-story-frame__label">{storyLabel}</p>
        <nav className="player-story-frame__nav" aria-label="Story">
          <Link href="/stories#my-stories" prefetch={false}>
            My Stories
          </Link>
          <a
            href={NOW_HASH}
            aria-current={nowActive ? 'page' : undefined}
            onClick={markExplicit}
          >
            Now
          </a>
          <a
            href={JOURNAL_HASH}
            aria-current={nowActive ? undefined : 'page'}
            onClick={markExplicit}
          >
            Journal
          </a>
        </nav>
      </header>

      {showSituation ? (
        <div className="player-story-frame__situation">
          {situationLabel ? <p>{situationLabel}</p> : <span />}
          {statusLabel ? (
            <p className="player-story-frame__status" role="status">
              {statusLabel}
            </p>
          ) : null}
        </div>
      ) : null}

      {unread ? (
        <p className="player-story-frame__arrival">
          <button type="button" onClick={readNewPassage}>
            Read new passage
          </button>
        </p>
      ) : null}

      <div
        id="story-frame-now"
        ref={nowPanelRef}
        className="player-story-frame__panel player-story-frame__panel--now"
        tabIndex={-1}
        hidden={!nowActive}
        inert={!nowActive}
        data-mode="now"
      >
        <div
          className="player-story-frame__passage"
          data-fade={fadeIdentity === identity ? 'true' : undefined}
          key={identity}
        >
          {presentation ? (
            <NarrativePassage
              passageId={passageId}
              title={passageTitle}
              paragraphs={paragraphs}
              media={inlineMedia}
              identity={identity}
              arrival="none"
              held={intentionsDisabled}
              suppressArrival
              headingRef={nowHeadingRef}
              headingFocusable
            />
          ) : (
            <NarrativeFlow
              passageId={passageId}
              title={passageTitle}
              paragraphs={paragraphs}
              held={intentionsDisabled}
              suppressArrival
              headingRef={nowHeadingRef}
              headingFocusable
            />
          )}
        </div>

        {memory ? <p className="player-story-frame__memory">{memory}</p> : null}
        {stageExtras}

        <div
          onFocus={(event) => {
            const item = (event.target as Element).closest(
              '[data-intention-id]',
            );
            focusedChoice.current = item instanceof HTMLElement ? item : null;
          }}
          onBlur={(event) => {
            // A blur toward another element is a deliberate move; removal gives null.
            if (event.relatedTarget) focusedChoice.current = null;
          }}
        >
          <DecisionGroup
            heading={thresholdHeading}
            intentions={intentions}
            disabled={intentionsDisabled}
            treatmentFor={treatmentFor}
            onSelect={(id) => onIntentionSelect?.(id)}
          />
        </div>
      </div>

      <section
        id="story-journal"
        className="player-story-frame__panel player-story-frame__panel--journal"
        aria-labelledby="story-journal-heading"
        hidden={nowActive}
        inert={nowActive}
        data-mode="journal"
      >
        <h2
          id="story-journal-heading"
          ref={journalHeadingRef}
          tabIndex={-1}
          className="player-story-frame__journal-heading"
        >
          Journal
        </h2>
        {renderJournal(!nowActive)}
      </section>

      {details ? (
        <details className="player-story-frame__details">
          <summary>Details</summary>
          {details}
        </details>
      ) : null}
    </div>
  );
}
