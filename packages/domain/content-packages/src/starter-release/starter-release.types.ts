import type { PreparedTemplate } from '../starter-templates/template.rules.js';

/** What is wrong with a starter's prepared setup, as the host judges it (CPK-36). */
export type SetupCheck = (
  setup: NonNullable<PreparedTemplate['setup']> & { readonly prompt: string },
) => readonly string[];

export interface TemplateSummary {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
}

export interface StarterRelease {
  listTemplates(): readonly TemplateSummary[];
  getTemplate(key: string): PreparedTemplate | undefined;
}
