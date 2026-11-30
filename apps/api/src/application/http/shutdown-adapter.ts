import { ExpressAdapter } from '@nestjs/platform-express';
import type { FixtureLane } from './request-lane.js';

/**
 * Enabled-only host adapter (D08-E1-04 A5). Latches the fixture lane drain
 * synchronously before the stock adapter begins closing. The actual drain is
 * awaited by the lane's own shutdown hook and by the database lifecycle.
 */
export class D08ExpressAdapter extends ExpressAdapter {
  constructor(private readonly lane: FixtureLane) {
    super();
  }

  override beforeClose(): ReturnType<ExpressAdapter['beforeClose']> {
    this.lane.latchDrain();
    return super.beforeClose();
  }
}
