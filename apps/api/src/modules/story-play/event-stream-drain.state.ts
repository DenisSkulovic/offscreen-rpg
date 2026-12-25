import { Injectable } from '@nestjs/common';
import type { BeforeApplicationShutdown } from '@nestjs/common';

/** Tells every open event stream that the drain has begun (API-65). */
@Injectable()
export class EventStreamDrain implements BeforeApplicationShutdown {
  private readonly begun = new AbortController();

  readonly signal: AbortSignal = this.begun.signal;

  /** Runs before Nest stops the HTTP server. */
  beforeApplicationShutdown(): void {
    this.begun.abort();
  }
}
