'use client';

import type { StoryView } from '@offscreen/story-play/schemas';
import { useState } from 'react';
import type { StorySnapshot } from '../queries';
import { stepText } from '../story-text';

/** A failed step, with what tells it from another one, where the view names it. */
interface Failure {
  text: string;
  attemptId?: string | undefined;
  setupStepId?: string | undefined;
}

function failureOf(view: StoryView): Failure | null {
  const { continuation, setup } = view;
  return continuation?.state === 'failed'
    ? {
        text: stepText(continuation, setup ? 'setup' : 'passage'),
        attemptId: continuation.retry?.attemptId,
        setupStepId: setup?.commands.requestSetup?.stepId,
      }
    : null;
}

/** A retry that is withdrawn makes no new failure; another attempt or setup step does. */
function isOtherFailure(before: Failure, now: Failure): boolean {
  const differs = (a?: string, b?: string) => !!a && !!b && a !== b;
  return (
    differs(before.attemptId, now.attemptId) ||
    differs(before.setupStepId, now.setupStepId)
  );
}

interface Seen {
  last: Failure | null;
  /** How many came up since the page was opened. */
  count: number;
}

/** What a read of the story adds to what was seen, or `undefined` where it adds nothing. */
function nextSeen(seen: Seen | undefined, now: Failure | null) {
  if (!seen) {
    return { last: now, count: 0 };
  }
  if (!now) {
    return seen.last ? { ...seen, last: null } : undefined;
  }
  return !seen.last || isOtherFailure(seen.last, now)
    ? { last: now, count: seen.count + 1 }
    : undefined;
}

/** The failure that came up while the page was open, counted; none that stood when it was opened. */
export function useNewFailure(story: StorySnapshot | undefined) {
  const [seen, setSeen] = useState<Seen>();
  const now = story?.kind === 'story' ? failureOf(story.view) : undefined;
  const next = now === undefined ? undefined : nextSeen(seen, now);
  if (next) {
    setSeen(next);
  }
  return now && seen && seen.count > 0
    ? { text: now.text, count: seen.count }
    : null;
}
