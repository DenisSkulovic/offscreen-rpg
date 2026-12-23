import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import type { Tx } from '@offscreen/db';
import type { EditionRepository } from '../editions/edition.repository.js';
import type { EditionRef } from '../editions/edition.types.js';
import {
  NOT_AVAILABLE,
  type NotAvailable,
} from '../operations/operation.types.js';
import { normalizeMaskedIds } from '../search/mask.rules.js';
import { isPgNarrowable, toCandidateSql } from './dialect.rules.js';
import {
  toScanOptions,
  type GrepEditionOptions,
} from './grep-options.mapper.js';
import { buildCandidateWhere } from './grep-page.mapper.js';
import type { GrepPageService } from './grep-page.service.js';
import type { GrepScanService } from './grep-scan.service.js';
import { GrepMaskError } from './grep.errors.js';
import type { GrepEditionResult, PageScope } from './grep.types.js';

/** The longest accepted pattern (the dialect bound). */
const MAX_GREP_PATTERN_LENGTH = 1000;

/** Greps one exact edition in the caller's snapshot. */
export class GrepService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'isIndexed' | 'readIsolationLevel'
    >,
    private readonly pages: Pick<GrepPageService, 'fetcherFor'>,
    private readonly scans: GrepScanService,
  ) {}

  /**
   * The caller holds the REPEATABLE READ transaction in which it authorized the read (one
   * snapshot, so a concurrent edit's prune can never hide an indexed text); any other
   * isolation level is refused. An edition that does not exist is `not-available` (DC-57),
   * as in search. It reads nothing outside the edition scope (and the optional `path` under
   * it). An indexed edition is narrowed and read from `collection_search_text`; any other
   * edition is decoded page by page with no narrowing.
   */
  async grepEdition(
    tx: Tx,
    ref: EditionRef,
    options: GrepEditionOptions,
  ): Promise<GrepEditionResult | NotAvailable> {
    if (options.pattern.length > MAX_GREP_PATTERN_LENGTH) {
      throw new UnsupportedGrepPatternError(
        options.pattern,
        `pattern longer than ${String(MAX_GREP_PATTERN_LENGTH)} characters`,
      );
    }
    const predicate = toCandidateSql(options.pattern, options.caseSensitive);
    const masked = normalizeMaskedIds(options.maskedDocumentIds);
    if (!masked.ok) {
      throw new GrepMaskError(masked.reason, options.path);
    }
    if (!(await this.requireSnapshot(tx, ref))) {
      return NOT_AVAILABLE;
    }
    const source = (await this.editions.isIndexed(tx, ref))
      ? 'indexed'
      : 'on-demand';
    const narrowing =
      source === 'indexed' &&
      isPgNarrowable(options.pattern, options.caseSensitive)
        ? predicate
        : undefined;
    const scope: PageScope = {
      where: buildCandidateWhere(ref, options.path, masked.ids, narrowing),
      source,
      collectionId: ref.collectionId,
      deadlineAt: options.deadlineAt,
      signal: options.signal,
    };
    return this.scans.scanPages(
      this.pages.fetcherFor(tx, scope),
      toScanOptions(options),
    );
  }

  /** Refuses anything but a REPEATABLE READ snapshot; false when the edition does not exist. */
  private async requireSnapshot(tx: Tx, ref: EditionRef): Promise<boolean> {
    const level = await this.editions.readIsolationLevel(tx);
    if (level !== 'repeatable read') {
      throw new Error(
        `grepEdition requires a REPEATABLE READ transaction, found ${level ?? 'unknown'}`,
      );
    }
    return this.editions.exists(tx, ref);
  }
}
