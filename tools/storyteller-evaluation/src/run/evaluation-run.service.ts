import type { CaseCatalogService } from '../cases/case-catalog.service.js';
import type { CheckedCase, PlayableCase } from '../cases/case.types.js';
import { judgeExpectations } from '../expectations/expectation.rules.js';
import type { TemporalServerClient } from '../trial/temporal-server.client.js';
import type { TrialService } from '../trial/trial.service.js';
import type { TrialPlay } from '../trial/trial.types.js';
import type { RunRecordClient } from './run-record.client.js';
import { toRunRecord } from './record.mapper.js';
import type { TrialResult } from './record.mapper.js';
import { isComplete, isPartial, listTurns, planRun } from './run-plan.rules.js';
import type { Turn } from './run-plan.rules.js';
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
      /** The names of the cases that a replay has no recording for. */
      readonly unrecorded: readonly string[];
      /** Each is told when it has ended. */
      readonly trials: AsyncIterable<PlayedTrial>;
      /** Writes the record of what was played. */
      readonly conclude: () => Promise<Conclusion>;
    };

/** What the record is made of. */
interface Recorded {
  readonly checkout: Checkout;
  readonly cases: readonly PlayableCase[];
  readonly planned: readonly PlayableCase[];
  readonly turns: readonly Turn[];
  readonly leftOut: readonly string[];
  readonly unrecorded: readonly string[];
  readonly results: readonly TrialResult[];
}

/** What became of the recording of a trial. */
interface Kept {
  /** Whether answers that should be on disk are lost (EVL-76). */
  readonly lost?: boolean;
  readonly problem?: string;
}

/** The trials that are being played. */
type Running = Map<
  Turn,
  Promise<{
    readonly turn: Turn;
    readonly result: TrialResult;
    readonly lost: boolean;
  }>
>;

/** EVL-38. */
const AT_ONCE = 4;

/** Plans the trials, has them played on one Temporal server, judges them and writes the record and the recordings. */
export class EvaluationRunService {
  constructor(
    private readonly cases: Pick<CaseCatalogService, 'checkCases'>,
    private readonly trials: Pick<TrialService, 'playTrial'>,
    private readonly temporal: Pick<TemporalServerClient, 'start' | 'close'>,
    private readonly records: Pick<
      RunRecordClient,
      'readCheckout' | 'isTaken' | 'toRecordingFile' | 'writeNew'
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
    const { names, heldOut, trials, replay = false } = request;
    const plan = planRun(whole, names, heldOut, replay);
    if (plan.kind === 'refused') {
      return plan;
    }
    const turns = plan.cases.flatMap((played) =>
      listTurns(played, trials, replay),
    );
    // Before a trial: a run is not played for a file that cannot be written (EVL-34, EVL-75).
    const taken = await this.listTaken(request, turns);
    if (taken.length > 0) {
      return {
        kind: 'refused',
        refusals: taken.map((file) => `${file}: exists already`),
      };
    }
    // What was changed while the run was played is no part of what it played (EVL-30).
    const checkout = await this.records.readCheckout();
    const results: TrialResult[] = [];
    return {
      kind: 'planned',
      leftOut: plan.leftOut,
      unrecorded: plan.unrecorded,
      trials: this.playEach(turns, results, request),
      conclude: async () =>
        await this.writeRecord(request, {
          checkout,
          cases: whole,
          planned: plan.cases,
          turns,
          leftOut: plan.leftOut,
          unrecorded: plan.unrecorded,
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

  /** The files that the run would write and that are there. */
  private async listTaken(
    { file, record }: RunRequest,
    turns: readonly Turn[],
  ): Promise<string[]> {
    const recordings = record
      ? turns.map(({ played, trial }) =>
          this.records.toRecordingFile(played.name, trial),
        )
      : [];
    const taken: string[] = [];
    for (const one of [file, ...recordings]) {
      if (await this.records.isTaken(one)) {
        taken.push(one);
      }
    }
    return taken;
  }

  private async *playEach(
    turns: readonly Turn[],
    results: TrialResult[],
    { interrupted, record = false }: RunRequest,
  ): AsyncGenerator<PlayedTrial> {
    await this.temporal.start();
    const running: Running = new Map();
    const waiting = [...turns];
    try {
      for (;;) {
        if (!interrupted.aborted) {
          this.startTurns(waiting, running, record);
        }
        if (running.size === 0) {
          return;
        }
        const { turn, result, lost } = await Promise.race(running.values());
        running.delete(turn);
        results.push(result);
        if (lost) {
          // No further answer is asked for where it cannot be kept (EVL-76).
          waiting.length = 0;
        }
        yield this.toPlayedTrial(result);
      }
    } finally {
      await Promise.allSettled(running.values());
      await this.temporal.close();
    }
  }

  /** Takes turns that wait until as many are played as may be at once (EVL-38). */
  private startTurns(waiting: Turn[], running: Running, record: boolean): void {
    for (const turn of waiting.splice(0, AT_ONCE - running.size)) {
      running.set(turn, this.playTurn(turn, record));
    }
  }

  private async playTurn(turn: Turn, record: boolean) {
    const { played, trial, answers } = turn;
    const play = await this.trials.playTrial(played, answers);
    const verdicts = judgeExpectations(played.content.expect, play);
    const { lost = false, problem } = record
      ? await this.keepAnswers(turn, play)
      : {};
    const result = {
      played,
      trial,
      play,
      verdicts,
      replayed: answers,
      problem,
    };
    return { turn, result, lost };
  }

  /** Writes the answers of a trial, however it ended, and tries the recording once (EVL-73, EVL-77). */
  private async keepAnswers(
    { played, trial }: Turn,
    { answers, end }: TrialPlay,
  ): Promise<Kept> {
    if (answers.length === 0) {
      return {};
    }
    const file = this.records.toRecordingFile(played.name, trial);
    try {
      await this.records.writeNew(
        file,
        `${JSON.stringify(answers, null, 2)}\n`,
      );
    } catch (error) {
      return {
        lost: true,
        problem: `recording not written: ${String(error)}`,
      };
    }
    if (end.kind === 'broken') {
      return {};
    }
    const replayed = await this.trials.playTrial(played, answers);
    return replayed.end.kind === 'broken'
      ? { problem: `not replayable: ${replayed.end.reason}` }
      : {};
  }

  private toPlayedTrial({
    played,
    trial,
    play,
    verdicts,
    problem,
  }: TrialResult): PlayedTrial {
    const missed = played.content.expect.flatMap(({ target, operator }, at) => {
      const verdict = verdicts?.[at];
      return verdict?.verdict === 'missed'
        ? [{ number: at + 1, target, operator, reason: verdict.reason }]
        : [];
    });
    return {
      name: played.name,
      trial,
      end: play.end,
      missed,
      ...(problem !== undefined && { problem }),
    };
  }

  private async writeRecord(
    { names, heldOut, trials, replay = false, file }: RunRequest,
    { checkout, cases, planned, turns, leftOut, unrecorded, results }: Recorded,
  ): Promise<Conclusion> {
    const plan = {
      cases: planned.map(({ name }) => name),
      heldOut,
      trials: replay
        ? Object.fromEntries(
            planned.map(({ name, recordings }) => [
              name,
              recordings.map(({ trial }) => trial),
            ]),
          )
        : trials,
      replay,
    };
    const complete = isComplete(turns, results);
    const partial = isPartial(names, turns, unrecorded);
    const record = toRunRecord({
      checkout,
      cases,
      plan,
      leftOut,
      unrecorded,
      complete,
      partial,
      results,
    });
    await this.records.writeNew(file, `${JSON.stringify(record, null, 2)}\n`);
    return { complete, partial };
  }
}
