import type { ModelServices } from '@offscreen/models/execution';
import type { Mode } from './story-play.types.js';

/** The model that writes or describes in one mode, as Models makes it: how it is called, booked and priced (SP-202, SP-241). */
export interface WriterModel extends Pick<
  ModelServices,
  'route' | 'quote' | 'prices' | 'maxOutputTokens'
> {
  readonly steps: Pick<ModelServices['steps'], 'prepareWire' | 'invoke'>;
}

/** The models of this Worker by mode. */
export type WriterModels = Readonly<Partial<Record<Mode, WriterModel>>>;
