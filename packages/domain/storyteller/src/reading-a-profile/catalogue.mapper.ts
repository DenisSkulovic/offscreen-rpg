import { toPresentation } from '../profiles/content.mapper.js';
import type {
  ProfileListItem,
  ProfileRow,
  SelectableProfileListItem,
  SelectableRow,
} from './catalogue.types.js';

export function toListItem(row: ProfileRow): ProfileListItem {
  return {
    id: row.id,
    kind: row.kind,
    role: row.role,
    isPublic: row.isPublic,
    isArchived: row.isArchived,
    headRevisionId: row.headRevisionId,
    headRevision: row.headRevision,
    name: row.name,
    description: row.description,
  };
}

export function toSelectableItem(
  row: SelectableRow,
): SelectableProfileListItem {
  return {
    profileId: row.id,
    headRevisionId: row.headRevisionId,
    headRevision: row.headRevision,
    kind: row.kind,
    builtinKey: row.builtinKey,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    presentation: toPresentation(row.presentation),
  };
}
