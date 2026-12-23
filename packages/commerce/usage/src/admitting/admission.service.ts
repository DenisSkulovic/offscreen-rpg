import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.rules.js';
import {
  headroomInput,
  openInput,
  type HeadroomInput,
  type OpenInput,
} from './admission.schema.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { MeterRepository } from '../meters/meter.repository.js';
import { positionOf } from '../meters/meter.rules.js';
import type { AdmissionCheckService } from './admission-check.service.js';
import type { AdmissionRepository } from './admission.repository.js';
import {
  replayedOpening,
  windowsToJoin,
  type Opening,
} from './admission.rules.js';

type Opened =
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict;

/**
 * Admission (USG-9 to USG-13, USG-63, USG-64): holds every allocation against every
 * applicable limit at once, or refuses and writes nothing. The admission time is read once,
 * after the finance lock is held, by the public operations; the `At` steps take it as an
 * ordinary parameter and read no clock, so a test can place an admission anywhere in time.
 */
export class AdmissionService {
  constructor(
    private readonly admissions: AdmissionCheckService,
    private readonly openings: AdmissionRepository,
    private readonly meters: MeterRepository,
    private readonly ledger: Pick<LedgerRepository, 'readClockTime'>,
  ) {}

  /** USG-63: the admission time is read once, after the lock is held. */
  async openOperation(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    return this.openOperationAt(
      tx,
      fin,
      input,
      await this.ledger.readClockTime(tx),
    );
  }

  /** USG-9 to USG-13: holds every allocation against every applicable limit at `at`, or refuses. */
  async openOperationAt(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
    at: string,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const open = parsed.data;
    const deadline = new Date(open.deadline).toISOString();
    // USG-11: the answer the task key already has, if it was used.
    const replay = replayedOpening(
      await this.openings.findByTaskKey(tx, open.taskKey, deadline),
      open,
    );
    if (replay !== undefined) {
      return replay;
    }
    const admitted = await this.admissions.checkAdmission(tx, open, at);
    if ('status' in admitted) {
      return admitted;
    }
    const op = await this.openings.insertOperation(tx, open, { deadline, at });
    await this.openings.recordWindows(
      tx,
      op.id,
      windowsToJoin(admitted.counted, at),
    );
    await this.holdAllocations(tx, op, open.allocations);
    return { status: 'opened', operationId: op.id };
  }

  async checkHeadroom(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
  ): Promise<{ readonly status: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    return this.checkHeadroomAt(
      tx,
      fin,
      input,
      await this.ledger.readClockTime(tx),
    );
  }

  /** USG-12: whether an operation with these allocations would be admitted at `at`. Writes nothing. */
  async checkHeadroomAt(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
    at: string,
  ): Promise<{ readonly status: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = headroomInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const admitted = await this.admissions.checkAdmission(tx, parsed.data, at);
    return 'status' in admitted ? admitted : { status: 'ok' };
  }

  /** USG-9: holds each allocation in every scope it belongs to. */
  private async holdAllocations(
    tx: Tx,
    op: Parameters<MeterRepository['moveMeters']>[1]['op'],
    allocations: Opening['allocations'],
  ): Promise<void> {
    for (const a of allocations) {
      await this.meters.moveMeters(tx, {
        op,
        route: a,
        before: undefined,
        after: positionOf(
          { closed: false },
          {
            capMicrousd: a.maxMicrousd,
            settledMicrousd: 0n,
            reservedMicrousd: 0n,
          },
        ),
      });
    }
  }
}
