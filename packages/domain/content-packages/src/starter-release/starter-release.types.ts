import type { PreparedTemplate } from '../starter-templates/template.rules.js';

export interface TemplateSummary {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
}

export interface StarterRelease {
  listTemplates(): readonly TemplateSummary[];
  getTemplate(key: string): PreparedTemplate | undefined;
}
