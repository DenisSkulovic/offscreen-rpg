import { toProfileContent } from '../profiles/content.mapper.js';
import type { RevisionRow } from '../profiles/profile.types.js';

/** Outward projection: no provenance, receipts or collaborator data. */
export interface RevisionView {
  id: string;
  revision: number;
  name: string;
  description: string;
  body: string;
  presentation: Record<string, string>;
  skillVersionIds: string[];
  createdAt: string;
}

export function toRevisionView(
  row: RevisionRow,
  skillVersionIds: string[],
): RevisionView {
  const content = toProfileContent(row, skillVersionIds);
  return {
    id: row.id,
    revision: row.revision,
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: content.presentation,
    skillVersionIds,
    createdAt: row.createdAt,
  };
}
