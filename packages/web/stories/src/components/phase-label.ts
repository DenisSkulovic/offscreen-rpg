import type { PlayerPhase } from '@offscreen/story-play/schemas';

const LABELS = new Map<PlayerPhase, string>([
  ['preparing', 'Preparing'],
  ['writing', 'Writing'],
  ['researching', 'Researching'],
  ['awaiting_publication', 'Almost ready'],
  ['held', 'On hold'],
  ['failed', 'Needs attention'],
  ['completed', 'Ready'],
]);

export function phaseLabel(phase: PlayerPhase): string {
  return LABELS.get(phase) ?? phase;
}
