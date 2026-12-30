import type { Refusal } from '../transaction/refusal.rules.js';
import type { UsageServices } from '../usage-services.types.js';

/** What each operation answers. A transaction can only be told to refuse; else it runs its body. */
export type UsageAnswers = {
  [K in Asked]: Awaited<ReturnType<UsageOperations[K]>>;
} & { readonly financeTransaction: Refusal };

/** What each operation is asked: its last argument. */
export type UsageInputs = {
  [K in Exclude<Asked, keyof PlainReads>]: Parameters<UsageOperations[K]>[2];
} & PlainReads & {
    readonly financeTransaction: undefined;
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

export interface UsageCall {
  readonly name: UsageCallName;
  readonly input: unknown;
}

/** Every operation of the services, by its name. */
type UsageOperations = UsageServices['accounts'] &
  UsageServices['operations'] &
  UsageServices['attempts'] &
  UsageServices['settlement'] &
  UsageServices['reports'];

type Asked = keyof UsageOperations;

/** The operations that take a plain connection and no proof of the lock. */
interface PlainReads {
  readonly findOperation: Parameters<UsageOperations['findOperation']>[1];
  readonly checkHeadroom: Parameters<UsageOperations['checkHeadroom']>[1];
}

/** An answer the case told; without `times` it applies from now on. */
interface Entry<K extends UsageCallName> {
  readonly told: Told<K>;
  readonly times: number | undefined;
}

type Entries = { readonly [K in UsageCallName]?: readonly Entry<K>[] };
type Inputs = { readonly [K in UsageCallName]?: readonly UsageInputs[K][] };

/** What a case tells the fake Usage to answer (USG-236), and what the fake was asked (USG-237). */
export class ToldAnswers {
  readonly calls: UsageCall[] = [];
  private readonly entries: Entries = {};
  private readonly inputs: Inputs = {};
  /** How many times each told answer was asked for. */
  private readonly asked = new Map<object, number>();

  tell<K extends UsageCallName>(name: K, told: Told<K>, times?: number): void {
    const earlier: readonly Entry<K>[] = this.entries[name] ?? [];
    Object.assign(this.entries, { [name]: [...earlier, { told, times }] });
  }

  listInputs<K extends UsageCallName>(name: K): readonly UsageInputs[K][] {
    return this.inputs[name] ?? [];
  }

  /** Records the call; the told answer that still applies, or none. */
  take<K extends UsageCallName>(
    name: K,
    input: UsageInputs[K],
  ): Told<K> | undefined {
    this.calls.push({ name, input });
    const earlier: readonly UsageInputs[K][] = this.inputs[name] ?? [];
    Object.assign(this.inputs, { [name]: [...earlier, input] });
    const entry = this.entries[name]?.find(
      (told) => this.countAsked(told) < (told.times ?? Infinity),
    );
    if (entry === undefined) {
      return undefined;
    }
    this.asked.set(entry, this.countAsked(entry) + 1);
    return entry.told;
  }

  /** Fails the case that told an answer nobody asked for (USG-238). */
  verify(): void {
    const missed = Object.entries(this.entries).flatMap(([name, entries]) =>
      entries
        .filter((entry) => this.countAsked(entry) < (entry.times ?? 1))
        .map((entry) => {
          const asked = String(this.countAsked(entry));
          return `${name}: asked ${asked} of ${String(entry.times ?? 1)} times`;
        }),
    );
    if (missed.length > 0) {
      throw new Error(`fake Usage:\n  ${missed.join('\n  ')}`);
    }
  }

  private countAsked(entry: object): number {
    return this.asked.get(entry) ?? 0;
  }
}
