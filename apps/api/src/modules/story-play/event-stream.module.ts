import { Module } from '@nestjs/common';

import { EventStreamDrain } from './event-stream-drain.state.js';
import { StreamFiguresClient } from './stream-figures.client.js';

/** One instance of each for every route that streams. */
@Module({
  providers: [EventStreamDrain, StreamFiguresClient],
  exports: [EventStreamDrain, StreamFiguresClient],
})
export class EventStreamModule {}
