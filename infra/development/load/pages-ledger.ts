// Which page has learned of which change of its story, and how long after its commit (DEV-96).

interface Change {
  readonly version: number;
  readonly atMs: number;
}

/** One scene's changes and what each page has read of them. Versions rise; an unchanged story is 0. */
export class PageLedger {
  /** The story of each page, by the page's number. */
  private readonly storyOfPage: readonly number[];
  private readonly changes = new Map<number, Change[]>();
  private readonly seen: number[];
  private readonly latencies: number[] = [];
  /** When the last page so far learned of each version. */
  private readonly lastHeard = new Map<number, number>();

  constructor(storyOfPage: readonly number[]) {
    this.storyOfPage = storyOfPage;
    this.seen = storyOfPage.map(() => 0);
  }

  committed(story: number, version: number, atMs: number): void {
    const before = this.changes.get(story) ?? [];
    before.push({ version, atMs });
    this.changes.set(story, before);
  }

  /** The page read its story at `version`: each change it had not seen has now reached it. */
  saw(page: number, version: number, atMs: number): void {
    const last = this.seen[page] ?? 0;
    const story = this.storyOfPage[page] ?? 0;
    for (const change of this.changes.get(story) ?? []) {
      if (change.version > last && change.version <= version) {
        this.latencies.push(atMs - change.atMs);
        this.lastHeard.set(change.version, atMs);
      }
    }
    this.seen[page] = Math.max(last, version);
  }

  /** The pages that have not learned of the last change of their story. */
  listDeaf(): number[] {
    return this.storyOfPage.flatMap((story, page) => {
      const latest = this.changes.get(story)?.at(-1)?.version ?? 0;
      return (this.seen[page] ?? 0) < latest ? [page] : [];
    });
  }

  /** The changes that pages have not seen, one for each page and change. */
  countUnseen(): number {
    return this.storyOfPage.reduce(
      (unseen, story, page) =>
        unseen +
        (this.changes.get(story) ?? []).filter(
          (change) => change.version > (this.seen[page] ?? 0),
        ).length,
      0,
    );
  }

  findLastHeard(version: number): number | undefined {
    return this.lastHeard.get(version);
  }

  listLatencies(): readonly number[] {
    return this.latencies;
  }
}
