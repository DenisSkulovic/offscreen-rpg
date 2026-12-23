import type { PreparedTemplate } from '../starter-templates/template.rules.js';

export interface StarterPin {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
}

export interface TemplateSummary extends StarterPin {
  readonly title: string;
  readonly summary: string;
}

export interface StarterRelease {
  listTemplates(): readonly TemplateSummary[];
  getTemplate(key: string): PreparedTemplate | undefined;
}
