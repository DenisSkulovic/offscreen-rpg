import type {
  ExpectedStatement,
  ScriptedAnswer,
  Statement,
} from './scripted-database.types.js';
import { described, fits, isTransactionControl } from './statement.rules.js';

/** The expected statements of one case, what was asked, and what was wrong. */
export class Script {
  readonly statements: Statement[] = [];
  private readonly refused: string[] = [];
  private readonly asked = new Map<ExpectedStatement, number>();

  constructor(private readonly expected: readonly ExpectedStatement[]) {}

  async answer(statement: Statement): Promise<ScriptedAnswer> {
    this.statements.push(statement);
    const found = this.expected.find(
      (e) =>
        (this.asked.get(e) ?? 0) < (e.times ?? Infinity) && fits(e, statement),
    );
    if (found === undefined) {
      if (isTransactionControl(statement)) {
        return [];
      }
      return this.refuse(
        new Error(
          `no expected statement fits: ${described(statement.text, statement.values)}`,
        ),
      );
    }
    this.asked.set(found, (this.asked.get(found) ?? 0) + 1);
    const { answer = [] } = found;
    if (typeof answer !== 'function') {
      return answer;
    }
    try {
      return await answer(statement);
    } catch (error) {
      return this.refuse(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  /** Fails the case that asked for something else than it expected. */
  verify(): void {
    const missed = this.expected.flatMap((e) => {
      const asked = this.asked.get(e) ?? 0;
      const enough = e.times ?? Math.max(asked, 1);
      if (asked === enough || (asked === 0 && e.optional === true)) {
        return [];
      }
      const count =
        asked === 0
          ? 'never asked'
          : `asked ${String(asked)} of ${String(e.times)} times`;
      return [`${count}: ${described(e.statement, e.values)}`];
    });
    const problems = [...this.refused, ...missed];
    if (problems.length > 0) {
      throw new Error(`scripted database:\n  ${problems.join('\n  ')}`);
    }
  }

  /** The code under test may catch the error, so the case is told again when it ends. */
  private refuse(error: Error): Error {
    this.refused.push(error.message);
    return error;
  }
}
