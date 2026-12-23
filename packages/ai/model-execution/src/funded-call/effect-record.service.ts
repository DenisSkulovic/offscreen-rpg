import type { UsageServices } from '@offscreen/usage/composition';
import type { ModelFinanceService } from '../settling/finance.service.js';

/** The early record of the provider's effect id (MEX-12). */
export class EffectRecordService {
  constructor(
    private readonly finance: ModelFinanceService,
    private readonly settlement: UsageServices['settlement'],
  ) {}

  /** A finance transaction of its own; a failure is logged without content and dropped. */
  async record(attemptId: string, effectId: string): Promise<void> {
    const dropped = () => {
      console.error(
        `model call: the early provider id of ${attemptId} was not recorded`,
      );
    };
    await this.finance
      .transaction((tx, fin) =>
        this.settlement.recordEffect(tx, fin, { attemptId, effectId }),
      )
      .then((result) => {
        if (
          result.status !== 'committed' ||
          result.value.status !== 'recorded'
        ) {
          dropped();
        }
      }, dropped);
  }
}
