// D06 E1 fixture authority schema declaration (test-only; not a registry migration, no ordinary app activation).
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const FIXTURE_SCHEMA_SQL_URL = new URL(
  './fixture-schema.sql',
  import.meta.url,
);

export const FIXTURE_RELATIONS = Object.freeze([
  'fixture_owner',
  'fixture_campaign',
  'fixture_operation',
  'fixture_effect',
  'fixture_stage',
  'fixture_scene',
]);

// Canonical D06 registry tables the fixture must never alter.
export const CANONICAL_D06_RELATIONS = Object.freeze([
  'story_execution',
  'story_execution_invocation',
  'story_execution_delivery',
]);

export const FIXTURE_OUTBOX_TOPIC = 'story-execution.fixture.v1';
export const FIXTURE_CHOICE_KEY = 'continue.v1';

export function readFixtureSchemaSql() {
  return readFileSync(FIXTURE_SCHEMA_SQL_URL, 'utf8');
}

export function fixtureSchemaSha256() {
  return createHash('sha256').update(readFixtureSchemaSql()).digest('hex');
}
