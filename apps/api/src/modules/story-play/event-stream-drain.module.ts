import { Module } from '@nestjs/common';

import { EventStreamDrain } from './event-stream-drain.state.js';

/** One instance for every route that streams. */
@Module({ providers: [EventStreamDrain], exports: [EventStreamDrain] })
export class EventStreamDrainModule {}
