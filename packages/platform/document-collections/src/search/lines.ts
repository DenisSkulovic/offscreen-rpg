/**
 * Line extraction for `grep`, matching the host-side grep of Mastra 1.82.0
 * (`@mastra/core` workspace `mastra_workspace_grep`), which is what the
 * local filesystem runs. Pinned conventions, all verified by
 * `test/unit/grep-lines.test.ts` against that tool:
 * - lines are `body.split('\n')`; `\r` stays in the line text, a BOM stays in
 *   line 1 (so it shifts the column), a trailing `\n` yields a final empty line;
 * - at most ONE match per line: `regex.exec` from index 0; the reported
 *   `column` is that match's 0-based UTF-16 index in the line (tool prints +1);
 * - a bound counts matching lines, not occurrences;
 * - context is the plain neighbouring lines, clamped to the body, with no
 *   truncation at this layer;
 * - flags are the caller's (`g` or `gi`; never `m`), so `^`/`$` anchor to the
 *   line text only and `$` does not match before a kept `\r`.
 */
export interface GrepLineMatch {
  /** 1-based line number. */
  line: number;
  /** 0-based UTF-16 index of the match start within the line. */
  column: number;
  text: string;
  before?: string[];
  after?: string[];
}

export interface LineBounds {
  /** Matching lines allowed in this body. */
  maxCountPerFile?: number;
  /** Remaining matching-line budget across the whole search. */
  maxTotalMatches?: number;
  contextLines?: number;
}

export interface ExtractedLines {
  matches: GrepLineMatch[];
  /** Set when a further matching line existed beyond the named bound. */
  truncatedBy?: 'maxCountPerFile' | 'maxTotalMatches';
}

export function extractLines(
  body: string,
  regex: RegExp,
  bounds: LineBounds = {},
): ExtractedLines {
  const lines = body.split('\n');
  const context = Math.max(0, Math.floor(bounds.contextLines ?? 0));
  const perFile = bounds.maxCountPerFile ?? Infinity;
  const total = bounds.maxTotalMatches ?? Infinity;
  const limit = Math.min(perFile, total);
  const matches: GrepLineMatch[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i] as string;
    regex.lastIndex = 0;
    const found = regex.exec(text);
    if (!found) {
      continue;
    }
    if (matches.length >= limit) {
      return {
        matches,
        truncatedBy: total <= perFile ? 'maxTotalMatches' : 'maxCountPerFile',
      };
    }
    const match: GrepLineMatch = { line: i + 1, column: found.index, text };
    if (context > 0) {
      match.before = lines.slice(Math.max(0, i - context), i);
      match.after = lines.slice(i + 1, i + 1 + context);
    }
    matches.push(match);
  }
  return { matches };
}
