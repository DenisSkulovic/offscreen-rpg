import type { Refusal } from '../finance/refusal.types.js';
import type { UsageServices } from '../usage-services.types.js';

/* What a case tells the fake Usage to answer, and what the fake was asked. */

/** Every operation of the services, by its name. */
type UsageOperations = UsageServices['payers'] &
  UsageServices['admission'] &
  UsageServices['operations'] &
  UsageServices['attempts'] &
  UsageServices['settlement'] &
  UsageServices['reconciliation'] &
  UsageServices['clearance'] &
  UsageServices['reads'];

type Asked = keyof UsageOperations;

/** What each operation answers. A transaction can only be told to refuse; else it runs its body. */
export type UsageAnswers = {
  [K in Asked]: Awaited<ReturnType<UsageOperations[K]>>;
} & { financeTransaction: Refusal };

/** What each operation is asked: its last argument. */
export type UsageInputs = {
  [K in Exclude<Asked, 'readOperation'>]: Parameters<UsageOperations[K]>[2];
} & {
  readOperation: Parameters<UsageOperations['readOperation']>[1];
  financeTransaction: undefined;
};

export type UsageCallName = keyof UsageAnswers;

/** An answer, an error to throw, or a function of the input; `proceed` gives the fake's own answer. */
export type Told<K extends UsageCallName> =
  | UsageAnswers[K]
  | Error
  | ((
      input: UsageInputs[K],
      proceed: () => UsageAnswers[K],
    ) => UsageAnswers[K] | Promise<UsageAnswers[K]>);

interface Entry<K extends UsageCallName> {
  readonly told: Told<K>;
  readonly times: number | undefined;
  asked: number;
}

type Entries = { [K in UsageCallName]?: Entry<K>[] };
type Inputs = { [K in UsageCallName]?: UsageInputs[K][] };

export interface UsageCall {
  readonly name: UsageCallName;
  readonly input: unknown;
}

export class ToldAnswers {
  readonly calls: UsageCall[] = [];
  private readonly entries: Entries = {};
  private readonly inputs: Inputs = {};

  tell<K extends UsageCallName>(name: K, told: Told<K>, times?: number): void {
    const entries: Entry<K>[] = this.entries[name] ?? [];
    entries.push({ told, times, asked: 0 });
    Object.assign(this.entries, { [name]: entries });
  }

  inputsOf<K extends UsageCallName>(name: K): readonly UsageInputs[K][] {
    return this.inputs[name] ?? [];
  }

  /** Records the call; the told answer that still applies, or none. */
  take<K extends UsageCallName>(
    name: K,
    input: UsageInputs[K],
  ): Told<K> | undefined {
    this.calls.push({ name, input });
    const inputs: UsageInputs[K][] = this.inputs[name] ?? [];
    inputs.push(input);
    Object.assign(this.inputs, { [name]: inputs });
    const entry = this.entries[name]?.find(
      ({ asked, times }) => asked < (times ?? Infinity),
    );
    if (entry === undefined) {
      return undefined;
    }
    entry.asked += 1;
    return entry.told;
  }

  /** Fails the case that told an answer nobody asked for. */
  verify(): void {
    const missed = Object.entries(this.entries).flatMap(([name, entries]) =>
      entries
        .filter(({ asked, times }) => asked < (times ?? 1))
        .map(
          ({ asked, times }) =>
            `${name}: asked ${String(asked)} of ${String(times ?? 1)} times`,
        ),
    );
    if (missed.length > 0) {
      throw new Error(`fake Usage:\n  ${missed.join('\n  ')}`);
    }
  }
}
