import { toPresentation } from '../profiles/content.mapper.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import type {
  ProfileListItem,
  SelectableProfileListItem,
} from './catalogue.types.js';

type ProfileRow = Awaited<
  ReturnType<CatalogueRepository['listProfiles']>
>[number];
type SelectableRow = Awaited<
  ReturnType<CatalogueRepository['listSelectable']>
>[number];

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
