import { describeOperation } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** The read of one operation over the ledger in memory. */
export class FakeReportService implements Rules<'readOperation'> {
  constructor(private readonly ledger: FakeLedgerState) {}

  readOperation: Rules['readOperation'] = (by) => {
    const op = this.ledger.current.operations.find((held) =>
      'operationId' in by
        ? held.operationId === by.operationId
        : held.taskKey === by.taskKey,
    );
    return op && describeOperation(op);
  };
}
