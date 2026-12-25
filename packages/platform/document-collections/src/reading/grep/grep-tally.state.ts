import type {
  CandidateRow,
  GrepEditionMatch,
  GrepEditionResult,
  IncompleteReason,
  ScanOptions,
} from './grep.types.js';
import type { ExtractedLines, LineBounds } from '../../lines/lines.rules.js';

/** What one scan has examined and found so far, against its two bounds. */
export class GrepTally {
  private readonly results: GrepEditionMatch[] = [];
  private scanned = 0;
  private remaining: number;

  constructor(private readonly options: ScanOptions) {
    this.remaining = options.maxTotalMatches ?? Infinity;
  }

  /** Whether the caller's match cap is used up. */
  get isFull(): boolean {
    return this.remaining <= 0;
  }

  /** Takes the row's bytes out of the scan budget; false when they do not fit. */
  admit(row: CandidateRow): boolean {
    if (this.scanned + row.utf8Bytes > this.options.maxScanBytes) {
      return false;
    }
    this.scanned += row.utf8Bytes;
    return true;
  }

  /** The line bounds the next body is matched within. */
  nextBounds(): LineBounds {
    const { maxCountPerFile, contextLines } = this.options;
    return {
      ...(maxCountPerFile === undefined ? {} : { maxCountPerFile }),
      ...(Number.isFinite(this.remaining)
        ? { maxTotalMatches: this.remaining }
        : {}),
      ...(contextLines === undefined ? {} : { contextLines }),
    };
  }

  record(row: CandidateRow, extracted: ExtractedLines): void {
    if (extracted.matches.length === 0) {
      return;
    }
    this.results.push({
      documentId: row.documentId,
      versionId: row.versionId,
      path: row.path,
      matches: extracted.matches,
    });
    this.remaining -= extracted.matches.length;
  }

  toResult(incomplete?: IncompleteReason): GrepEditionResult {
    return { kind: 'ok', results: this.results, incomplete };
  }
}
