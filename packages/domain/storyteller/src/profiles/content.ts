// Stored revision content: conversion to `ProfileContent`, equality with the
// head, and the mountable skill-set rule.
import { z } from 'zod';
import { inArray } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { canonicalJson } from '../canonical.js';
import { skillIdsOf, type RevisionRow } from '../db/queries.js';
import { skillVersion } from '../db/tables/index.js';
import {
  canonicalCreativeDefaults,
  writerFacingSettingsSchema,
  type WriterFacingSettingsV1,
} from '../settings/writer-facing.js';
import { normalizeContent, type ProfileContent } from './schemas.js';

export function creativeDefaultsOf(
  stored: unknown,
): WriterFacingSettingsV1 | null {
  if (stored === null) {
    return null;
  }
  const parsed = writerFacingSettingsSchema.safeParse(stored);
  if (!parsed.success) {
    throw new Error('profile revision creative defaults failed validation');
  }
  return canonicalCreativeDefaults(parsed.data);
}

const presentationSchema = z.record(z.string(), z.string());

/** The stored presentation map; it was validated when written. */
export function presentationOf(stored: unknown): Record<string, string> {
  return presentationSchema.parse(stored);
}

export function contentOf(
  row: RevisionRow,
  skillVersionIds: string[],
): ProfileContent {
  return {
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: presentationOf(row.presentation),
    skillVersionIds,
    creativeDefaults: creativeDefaultsOf(row.creativeDefaults),
  };
}

/** Whether normalized `content` equals the head's content exactly. */
export async function matchesHead(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
): Promise<boolean> {
  const current = normalizeContent(
    contentOf(head, await skillIdsOf(tx, head.id)),
  );
  return canonicalJson(current) === canonicalJson(content);
}

/**
 * A captured skill set must exist and mount: stored versions with distinct
 * names, the rule `skillSourceFor` enforces, checked before any revision is
 * written. One read establishes both; `ids` are already unique.
 */
export async function skillSetRefusal(
  tx: Tx,
  ids: readonly string[],
): Promise<'unknown-skill' | 'ambiguous-skill' | undefined> {
  if (ids.length === 0) {
    return undefined;
  }
  const rows = await tx
    .select({ name: skillVersion.name })
    .from(skillVersion)
    .where(inArray(skillVersion.id, [...ids]));
  if (rows.length !== ids.length) {
    return 'unknown-skill';
  }
  return new Set(rows.map((row) => row.name)).size === rows.length
    ? undefined
    : 'ambiguous-skill';
}
