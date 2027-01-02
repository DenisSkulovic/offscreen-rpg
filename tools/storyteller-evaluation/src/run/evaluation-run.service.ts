import type { CaseCatalogService } from '../cases/case-catalog.service.js';
import type { CheckedCase, PlayableCase } from '../cases/case.types.js';
import { judgeExpectations } from '../expectations/expectation.rules.js';
import type { TemporalServerClient } from '../trial/temporal-server.client.js';
import type { TrialService } from '../trial/trial.service.js';
import type { RunRecordClient } from './run-record.client.js';
import { toRunRecord } from './record.mapper.js';
import type { TrialResult } from './record.mapper.js';
import { isComplete, isPartial, planRun } from './run-plan.rules.js';
import type {
  Checkout,
  Conclusion,
  PlayedTrial,
  RunRequest,
} from './run.types.js';

export type Run =
  | { readonly kind: 'refused'; readonly refusals: readonly string[] }
  | {
      readonly kind: 'planned';
      /** The names of the held-out cases that are not played. */
      readonly leftOut: readonly string[];
      /** Each is told when it has ended. */
      readonly trials: AsyncIterable<PlayedTrial>;
      /** Writes the record of what was played. */
      readonly conclude: () => Promise<Conclusion>;
    };

interface Turn {
  readonly played: PlayableCase;
  readonly trial: number;
}

/** What the record is made of. */
interface Recorded {
  readonly checkout: Checkout;
  readonly cases: readonly PlayableCase[];
  readonly planned: readonly PlayableCase[];
  readonly leftOut: readonly string[];
  readonly results: readonly TrialResult[];
}

/** The trials that are being played. */
type Running = Map<
  Turn,
  Promise<{ readonly turn: Turn; readonly result: TrialResult }>
>;

/** EVL-38. */
const AT_ONCE = 4;

/** Plans the trials, has them played on one Temporal server, judges them and writes the record. */
export class EvaluationRunService {
  constructor(
    private readonly cases: Pick<CaseCatalogService, 'checkCases'>,
    private readonly trials: Pick<TrialService, 'playTrial'>,
    private readonly temporal: Pick<TemporalServerClient, 'start' | 'close'>,
    private readonly records: Pick<
      RunRecordClient,
      'readCheckout' | 'isTaken' | 'writeNew'
    >,
  ) {}

  /** Plays the cases of these names, or without names every case of the kind that is asked for. */
  async playCases(request: RunRequest): Promise<Run> {
    const checked = await this.cases.checkCases();
    const refusals = this.listRefusals(checked);
    if (refusals.length > 0) {
      return { kind: 'refused', refusals };
    }
    const whole = checked.flatMap((found) =>
      found.kind === 'whole' ? [found.case] : [],
    );
    const plan = planRun(whole, request.names, request.heldOut);
    if (plan.kind === 'refused') {
      return plan;
    }
    // Before a trial: a run is not played for a record that cannot be written (EVL-34).
    if (await this.records.isTaken(request.file)) {
      return {
        kind: 'refused',
        refusals: [`${request.file}: exists already`],
      };
    }
    // What was changed while the run was played is no part of what it played (EVL-30).
    const checkout = await this.records.readCheckout();
    const turns = plan.cases.flatMap((played) =>
      Array.from({ length: request.trials }, (_, at) => ({
        played,
        trial: at + 1,
      })),
    );
    const results: TrialResult[] = [];
    return {
      kind: 'planned',
      leftOut: plan.leftOut,
      trials: this.playEach(turns, results, request.interrupted),
      conclude: async () =>
        await this.writeRecord(request, {
          checkout,
          cases: whole,
          planned: plan.cases,
          leftOut: plan.leftOut,
          results,
        }),
    };
  }

  private listRefusals(checked: readonly CheckedCase[]): string[] {
    return checked.flatMap((found) =>
      found.kind === 'refused'
        ? found.refusals.map((refusal) => `${found.name}: ${refusal}`)
        : [],
    );
  }

  private async *playEach(
    turns: readonly Turn[],
    results: TrialResult[],
    interrupted: AbortSignal,
  ): AsyncGenerator<PlayedTrial> {
    await this.temporal.start();
    const running: Running = new Map();
    const waiting = [...turns];
    try {
      for (;;) {
        if (!interrupted.aborted) {
          this.startTurns(waiting, running);
        }
        if (running.size === 0) {
          return;
        }
        const { turn, result } = await Promise.race(running.values());
        running.delete(turn);
        results.push(result);
        yield this.toPlayedTrial(result);
      }
    } finally {
      await Promise.allSettled(running.values());
      await this.temporal.close();
    }
  }

  /** Takes turns that wait until as many are played as may be at once (EVL-38). */
  private startTurns(waiting: Turn[], running: Running): void {
    for (const turn of waiting.splice(0, AT_ONCE - running.size)) {
      running.set(turn, this.playTurn(turn));
    }
  }

  private async playTurn(turn: Turn) {
    const { played, trial } = turn;
    const play = await this.trials.playTrial(played);
    const verdicts = judgeExpectations(played.content.expect, play);
    return { turn, result: { played, trial, play, verdicts } };
  }

  private toPlayedTrial({
    played,
    trial,
    play,
    verdicts,
  }: TrialResult): PlayedTrial {
    const missed = played.content.expect.flatMap(({ target, operator }, at) => {
      const verdict = verdicts?.[at];
      return verdict?.verdict === 'missed'
        ? [{ number: at + 1, target, operator, reason: verdict.reason }]
        : [];
    });
    return { name: played.name, trial, end: play.end, missed };
  }

  private async writeRecord(
    { names, heldOut, trials, file }: RunRequest,
    { checkout, cases, planned, leftOut, results }: Recorded,
  ): Promise<Conclusion> {
    const plan = {
      cases: planned.map(({ name }) => name),
      heldOut,
      trials,
    };
    const complete = isComplete(plan, results);
    const partial = isPartial(names, trials);
    const record = toRunRecord({
      checkout,
      cases,
      plan,
      leftOut,
      complete,
      partial,
      results,
    });
    await this.records.writeNew(file, `${JSON.stringify(record, null, 2)}\n`);
    return { complete, partial };
  }
}
