import type { PlayerPhase } from '@offscreen/story-play/schemas';

export const PHASE_LABELS: Record<PlayerPhase, string> = {
  preparing: 'Preparing',
  writing: 'Writing',
  researching: 'Researching',
  awaiting_publication: 'Almost ready',
  held: 'On hold',
  failed: 'Needs attention',
  completed: 'Ready',
};
