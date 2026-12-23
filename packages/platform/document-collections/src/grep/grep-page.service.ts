import type { Tx } from '@offscreen/db';
import { digestOf } from '@offscreen/text-versioning';
import type { BodyReadService } from '../bodies/body-read.service.js';
import { DecodeDeadlineError } from './grep.errors.js';
import type { GrepPageRepository } from './grep-page.repository.js';
import { decodeBatches } from './grep.rules.js';
import type {
  CandidateRow,
  PageFetcher,
  PageQuery,
  PageScope,
} from './grep.types.js';

type StoredRow = CandidateRow & {
  readonly textId: string;
  readonly digest: string;
};

/** The pages of one edition's grep: the time budget, bounded decoding and verified text. */
export class GrepPageService {
  constructor(
    private readonly pages: GrepPageRepository,
    private readonly bodies: Pick<BodyReadService, 'readBodies'>,
  ) {}

  /**
   * The fetcher of one edition's pages. A savepoint per page: a statement timeout aborts only
   * the page, so the enclosing transaction stays usable and commits.
   */
  fetcherFor(tx: Tx, scope: PageScope): PageFetcher {
    return (after, size, maxBytes) =>
      tx.transaction((page) =>
        this.fetch(page, scope, {
          where: scope.where,
          after,
          size,
          maxBytes,
        }),
      );
  }

  private async fetch(
    page: Tx,
    scope: PageScope,
    q: PageQuery,
  ): Promise<CandidateRow[]> {
    await this.budget(page, scope);
    return scope.source === 'indexed'
      ? this.verify(page, scope, await this.pages.findIndexed(page, q))
      : this.decode(page, scope, q);
  }

  /** Whether the operation was aborted or its `performance.now()` deadline has passed. */
  private isOutOfTime(scope: PageScope): boolean {
    return (
      scope.signal?.aborted === true || performance.now() >= scope.deadlineAt
    );
  }

  /** Bounds the page's statements by the time that remains; none remaining stops before the query. */
  private async budget(page: Tx, scope: PageScope): Promise<void> {
    if (this.isOutOfTime(scope)) {
      throw new DecodeDeadlineError();
    }
    const remaining = Math.max(
      1,
      Math.floor(scope.deadlineAt - performance.now()),
    );
    await this.pages.setStatementTimeout(page, remaining);
  }

  /** The on-demand page's bodies, decoded in bounded batches; missing text is a failure. */
  private async decode(
    page: Tx,
    scope: PageScope,
    q: PageQuery,
  ): Promise<CandidateRow[]> {
    const rows = await this.pages.findOnDemand(page, q);
    const texts = new Map<string, string>();
    for (const batch of decodeBatches(rows)) {
      if (this.isOutOfTime(scope)) {
        throw new DecodeDeadlineError();
      }
      for (const [textId, text] of await this.bodies.readBodies(
        page,
        scope.collectionId,
        batch,
      )) {
        texts.set(textId, text);
      }
    }
    return rows.map(({ textId, ...row }): CandidateRow => {
      const text = texts.get(textId);
      if (text === undefined) {
        throw new Error('document text is missing');
      }
      return { ...row, text };
    });
  }

  /**
   * Indexed text is derived, never the authority for returned text (DC-67): a text that does
   * not hash to its digest is replaced by its committed body, decoded and verified by
   * the body reader (DC-76), and counted at its own size against the scan budget (DC-90).
   */
  private async verify(
    page: Tx,
    scope: PageScope,
    rows: readonly StoredRow[],
  ): Promise<CandidateRow[]> {
    const stale = rows
      .filter((row) => digestOf(row.text) !== row.digest)
      .map((row) => row.textId);
    if (stale.length === 0) {
      return [...rows];
    }
    if (this.isOutOfTime(scope)) {
      throw new DecodeDeadlineError();
    }
    const committed = await this.bodies.readBodies(
      page,
      scope.collectionId,
      stale,
    );
    return rows.map((row) => {
      const text = committed.get(row.textId);
      return text === undefined
        ? row
        : { ...row, text, utf8Bytes: Buffer.byteLength(text) };
    });
  }
}
