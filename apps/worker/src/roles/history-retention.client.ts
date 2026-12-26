// What Temporal itself says about how long it keeps the histories of one namespace.
import type { Client } from '@temporalio/client';

export class HistoryRetentionClient {
  constructor(
    private readonly connection: Client['connection'],
    private readonly namespace: string,
    private readonly timeoutMs: number,
  ) {}

  /** The namespace's retention in seconds; nothing when Temporal reports none. */
  async read(): Promise<number | undefined> {
    const { config } = await this.connection.withDeadline(
      Date.now() + this.timeoutMs,
      () =>
        this.connection.workflowService.describeNamespace({
          namespace: this.namespace,
        }),
    );
    const seconds = config?.workflowExecutionRetentionTtl?.seconds;
    return seconds === undefined || seconds === null
      ? undefined
      : Number(seconds);
  }
}
