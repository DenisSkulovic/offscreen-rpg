import { HttpResponse } from 'msw';
import type { Passage, StoryView } from '@offscreen/story-play/schemas';

export const STORY = '11111111-1111-4111-8111-111111111111';
export const ORIGIN = 'http://localhost:3000';
export const API = `${ORIGIN}/api/stories/${STORY}`;
export const OWNER = 'v1.player.tag';
/** Where the tab keeps the record of a sent command. */
export const RECORD = `offscreen.command.${OWNER}.${STORY}`;

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const passage = (n: number, text: string): Passage => ({
  number: n,
  text,
  content: 'present',
  options: [{ label: 'Open the door' }, { label: 'Walk away', risk: 'Costly' }],
  profile: { id: uuid(9), revision: 1 },
  edition: 0,
  publishedAt: '2026-12-07T00:00:00.000Z',
});

export const view = (
  current: Passage | null,
  over: Partial<StoryView> = {},
): StoryView => ({
  storyId: STORY,
  title: 'The Lagoon',
  mode: 'live',
  passage: current,
  continuation: null,
  next: current ? { maximum: '12000' } : null,
  ...over,
});

export const problem = (
  status: number,
  code: string,
  extra: Record<string, string> = {},
) =>
  HttpResponse.json(
    { type: 'about:blank', status, code, ...extra },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

export const accepted = () =>
  HttpResponse.json({ stepId: uuid(5) }, { status: 202 });

export const CAVE = {
  base: '#141210',
  second: '#4a3b2a',
  light: '#e08a3c',
  direction: 'below',
  spread: 'focused',
  haze: 'faint',
  texture: 'rough',
} as const;

export const SNOW = {
  base: '#dfe9f3',
  second: '#8fb0d0',
  light: '#ffffff',
  direction: 'above',
  spread: 'soft',
  haze: 'dense',
  texture: 'grainy',
} as const;

/** The surroundings, and each look in them; the newest look is last. */
export const surroundings = () =>
  document.querySelector<HTMLElement>('[data-scenery]');
export const looks = () => [
  ...document.querySelectorAll<HTMLElement>(
    '[data-scenery] [data-testid="look"]',
  ),
];
export const baseOf = (look: HTMLElement | undefined) =>
  look?.style.getPropertyValue('--ambience-base');
