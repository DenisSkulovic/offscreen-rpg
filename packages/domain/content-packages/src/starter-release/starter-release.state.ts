import type { PreparedTemplate } from '../starter-templates/template.rules.js';
import type {
  StarterRelease,
  TemplateSummary,
} from './starter-release.types.js';

/** One release as it was read: its listed templates, frozen before anyone sees them. */
export class ListedStarterRelease implements StarterRelease {
  private readonly summaries: readonly TemplateSummary[];

  constructor(private readonly templates: readonly PreparedTemplate[]) {
    this.summaries = templates.map((t) => ({
      key: t.key,
      version: t.version,
      digest: t.digest,
      title: t.title,
      summary: t.summary,
    }));
    this.deepFreeze([templates, this.summaries]);
    Object.freeze(this);
  }

  listTemplates(): readonly TemplateSummary[] {
    return this.summaries;
  }

  getTemplate(key: string): PreparedTemplate | undefined {
    return this.templates.find((t) => t.key === key);
  }

  /** Freezes plain prepared data and everything it holds. */
  private deepFreeze(value: unknown): void {
    if (
      typeof value === 'object' &&
      value !== null &&
      !Object.isFrozen(value)
    ) {
      Object.freeze(value);
      for (const child of Object.values(value)) {
        this.deepFreeze(child);
      }
    }
  }
}
