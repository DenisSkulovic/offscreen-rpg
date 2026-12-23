import {
  storedPresentationSchema,
  type ProfileContent,
} from './profile.schema.js';
import type { RevisionRow } from './profile.types.js';

export function toPresentation(stored: unknown): Record<string, string> {
  return storedPresentationSchema.parse(stored);
}

export function toProfileContent(
  row: RevisionRow,
  skillVersionIds: string[],
): ProfileContent {
  return {
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: toPresentation(row.presentation),
    skillVersionIds,
  };
}
