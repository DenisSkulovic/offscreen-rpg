import type { Failure } from '../failure/failure.types.js';

export type ContentStep =
  'stories' | 'shared-collections' | 'own-collections' | 'profiles';

/** How one step ended: `still_listed` is a step that made no progress (AE-16, AE-17). */
export type StepEnd = 'done' | 'out_of_time' | 'in_use' | 'still_listed';

export type ContentOutcome =
  | { readonly kind: 'erased' | 'unfinished' }
  | (Failure & { readonly kind: 'failed'; readonly step: ContentStep });
