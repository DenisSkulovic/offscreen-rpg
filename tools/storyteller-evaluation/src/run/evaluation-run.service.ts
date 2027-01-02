import type { CaseCatalogService } from '../cases/case-catalog.service.js';
import type { PlayableCase } from '../cases/case.types.js';
import { judgeExpectations } from '../expectations/expectation.rules.js';
import type { TemporalServerClient } from '../trial/temporal-server.client.js';
import type { TrialService } from '../trial/trial.service.js';
import { planRun } from './run-plan.rules.js';
import type { PlayedTrial } from './run.types.js';

export type Run =
  | { readonly kind: 'refused'; readonly refusals: readonly string[] }
  /** Each trial is played when it is asked for, and told when it has ended. */
  | { readonly kind: 'planned'; readonly trials: AsyncIterable<PlayedTrial> };

/** Decides which cases a run plays, has each played on one Temporal server and judges it. */
export class EvaluationRunService {
  constructor(
    private readonly cases: Pick<CaseCatalogService, 'checkCases'>,
    private readonly trials: Pick<TrialService, 'playTrial'>,
    private readonly temporal: Pick<TemporalServerClient, 'start' | 'close'>,
    private readonly interrupted: AbortSignal,
  ) {}

  /** Plays the cases of these names, or without names every case that is not held out. */
  async playCases(names: readonly string[]): Promise<Run> {
    const checked = await this.cases.checkCases();
    const refusals = checked.flatMap((found) =>
      found.kind === 'refused'
        ? found.refusals.map((refusal) => `${found.name}: ${refusal}`)
        : [],
    );
    if (refusals.length > 0) {
      return { kind: 'refused', refusals };
    }
    const whole = checked.flatMap((found) =>
      found.kind === 'whole' ? [found.case] : [],
    );
    const plan = planRun(whole, names);
    return plan.kind === 'refused'
      ? plan
      : { kind: 'planned', trials: this.playEach(plan.cases) };
  }

  private async *playEach(
    cases: readonly PlayableCase[],
  ): AsyncGenerator<PlayedTrial> {
    await this.temporal.start();
    try {
      for (const played of cases) {
        if (this.interrupted.aborted) {
          return;
        }
        yield await this.playAndJudge(played);
      }
    } finally {
      await this.temporal.close();
    }
  }

  private async playAndJudge(played: PlayableCase): Promise<PlayedTrial> {
    const play = await this.trials.playTrial(played);
    const verdicts = judgeExpectations(played.content.expect, play);
    const missed = played.content.expect.flatMap(({ target, operator }, at) =>
      verdicts?.[at] === 'missed' ? [{ number: at + 1, target, operator }] : [],
    );
    return { name: played.name, end: play.end, missed };
  }
}
