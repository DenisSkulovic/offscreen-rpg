// Workflow-safe, serializable agent manifest and its structural validation (CAP §3).
// The durable Workflow carries only this data; closures live in process-local bindings.
// Pure: no Node and no runtime `ai`/`zod`/`yaml` imports.
import { DISCOVERY_LIMITS, INITIAL_DISCOVERY, SELECT_TOOL_GROUP, planExposure } from './discovery.js';

export type VersionRef = Readonly<{ id: string; version: string }>;
export type AgentLimits = Readonly<{ maxSteps: number; maxToolCalls: number }>;

/** `attachment` is the provenance: the id of the attachment that contributed the tool. */
export type ManifestTool = Readonly<{
  name: string;
  version: string;
  kind: 'read' | 'write';
  attachment: string;
  /** sha256 hex of the canonical descriptor (name, version, kind, description, input JSON schema). */
  digest: string;
  /** UTF-8 bytes of the model-visible descriptor. */
  bytes: number;
}>;
export type ManifestGroup = Readonly<{ id: string; label: string; attachment: string; toolNames: readonly string[] }>;
export type ManifestSkill = Readonly<{ id: string; version: string; digest: string; attachment: string }>;

export type AgentManifest = Readonly<{
  format: 'agent-manifest-v1';
  definition: VersionRef;
  attachments: readonly VersionRef[];
  tools: readonly ManifestTool[];
  groups: readonly ManifestGroup[];
  skills: readonly ManifestSkill[];
  /** Present exactly when groups exist (the singleton exposure selector). */
  selector: Readonly<{ name: string; bytes: number }> | null;
  modelPolicy: VersionRef;
  limits: AgentLimits;
  terminal: 'text' | 'object';
}>;

export const MANIFEST_FORMAT = 'agent-manifest-v1';
export const MANIFEST_CAPS = Object.freeze({
  attachments: 8,
  tools: 128,
  groups: 32,
  skills: 32,
  labelLength: 64,
  limitValue: 10_000,
  serializedBytes: 64 * 1024,
});

export type ManifestRefusal =
  | 'malformed'
  | 'oversized'
  | 'duplicate'
  | 'unknown-reference'
  | 'selector-mismatch'
  | 'too-many-descriptors'
  | 'descriptors-too-large'
  | 'unknown-group';
export type ManifestValidation =
  | { ok: true; manifest: AgentManifest }
  | { ok: false; code: ManifestRefusal; detail: string };

export const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

class Malformed extends Error {
  constructor(
    readonly code: ManifestRefusal,
    detail: string,
  ) {
    super(detail);
  }
}

const fail = (code: ManifestRefusal, detail: string): never => {
  throw new Malformed(code, detail);
};

function record(value: unknown, keys: readonly string[], where: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('malformed', where);
  const actual = Object.keys(value);
  if (actual.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) return fail('malformed', where);
  return value as Record<string, unknown>;
}

function array(value: unknown, max: number, where: string): readonly unknown[] {
  if (!Array.isArray(value)) return fail('malformed', where);
  if (value.length > max) return fail('oversized', where);
  return value;
}

function text(value: unknown, pattern: RegExp, where: string): string {
  return typeof value === 'string' && pattern.test(value) ? value : fail('malformed', where);
}

function count(value: unknown, max: number, where: string): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : fail('malformed', where);
}

function versionRef(value: unknown, where: string): VersionRef {
  const raw = record(value, ['id', 'version'], where);
  return { id: text(raw['id'], ID_PATTERN, `${where}.id`), version: text(raw['version'], VERSION_PATTERN, `${where}.version`) };
}

function unique<T>(items: readonly T[], key: (item: T) => string, where: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(key(item))) fail('duplicate', `${where}:${key(item)}`);
    seen.add(key(item));
  }
}

/**
 * Validates untrusted manifest data and returns a normalized copy with a fixed key order, so
 * `JSON.stringify` of a valid manifest is canonical. Extra or missing keys are refused. Reachable
 * exposure (base + selector + each group) must fit the discovery budgets.
 */
export function validateManifest(value: unknown): ManifestValidation {
  try {
    const manifest = normalize(value);
    if (new TextEncoder().encode(JSON.stringify(manifest)).length > MANIFEST_CAPS.serializedBytes) {
      return fail('oversized', 'manifest');
    }
    for (const state of [INITIAL_DISCOVERY, ...manifest.groups.map((group) => ({ group: group.id, selections: 0 }))]) {
      const plan = planExposure(manifest, state);
      if (!plan.ok) return fail(plan.code, plan.detail ?? 'exposure');
    }
    return { ok: true, manifest };
  } catch (error) {
    if (error instanceof Malformed) return { ok: false, code: error.code, detail: error.message };
    throw error;
  }
}

function normalize(value: unknown): AgentManifest {
  const raw = record(
    value,
    ['format', 'definition', 'attachments', 'tools', 'groups', 'skills', 'selector', 'modelPolicy', 'limits', 'terminal'],
    'manifest',
  );
  if (raw['format'] !== MANIFEST_FORMAT) fail('malformed', 'format');
  if (raw['terminal'] !== 'text' && raw['terminal'] !== 'object') fail('malformed', 'terminal');

  const attachments = array(raw['attachments'], MANIFEST_CAPS.attachments, 'attachments').map((item, i) =>
    versionRef(item, `attachments[${i}]`),
  );
  unique(attachments, (a) => a.id, 'attachments');
  const attachmentIds = new Set(attachments.map((a) => a.id));
  const known = (id: string, where: string): string => (attachmentIds.has(id) ? id : fail('unknown-reference', where));

  const tools = array(raw['tools'], MANIFEST_CAPS.tools, 'tools').map((item, i): ManifestTool => {
    const t = record(item, ['name', 'version', 'kind', 'attachment', 'digest', 'bytes'], `tools[${i}]`);
    const name = text(t['name'], TOOL_NAME_PATTERN, `tools[${i}].name`);
    if (name === SELECT_TOOL_GROUP) fail('duplicate', `reserved:${name}`);
    if (t['kind'] !== 'read' && t['kind'] !== 'write') fail('malformed', `tools[${i}].kind`);
    return {
      name,
      version: text(t['version'], VERSION_PATTERN, `tools[${i}].version`),
      kind: t['kind'] as 'read' | 'write',
      attachment: known(text(t['attachment'], ID_PATTERN, `tools[${i}].attachment`), `tools[${i}].attachment`),
      digest: text(t['digest'], DIGEST_PATTERN, `tools[${i}].digest`),
      bytes: count(t['bytes'], DISCOVERY_LIMITS.maxDescriptorBytes * 4, `tools[${i}].bytes`),
    };
  });
  unique(tools, (t) => t.name, 'tools');
  const toolByName = new Map(tools.map((t) => [t.name, t]));

  const groups = array(raw['groups'], MANIFEST_CAPS.groups, 'groups').map((item, i): ManifestGroup => {
    const g = record(item, ['id', 'label', 'attachment', 'toolNames'], `groups[${i}]`);
    const label = typeof g['label'] === 'string' && g['label'].length > 0 && g['label'].length <= MANIFEST_CAPS.labelLength
      ? g['label']
      : fail('malformed', `groups[${i}].label`);
    const attachment = known(text(g['attachment'], ID_PATTERN, `groups[${i}].attachment`), `groups[${i}].attachment`);
    const toolNames = array(g['toolNames'], MANIFEST_CAPS.tools, `groups[${i}].toolNames`).map((name) =>
      text(name, TOOL_NAME_PATTERN, `groups[${i}].toolNames`),
    );
    if (toolNames.length === 0) fail('malformed', `groups[${i}].toolNames`);
    unique(toolNames, (n) => n, `groups[${i}].toolNames`);
    for (const name of toolNames) {
      // A group never lends another attachment's tool.
      if (toolByName.get(name)?.attachment !== attachment) fail('unknown-reference', `groups[${i}]:${name}`);
    }
    return { id: text(g['id'], ID_PATTERN, `groups[${i}].id`), label, attachment, toolNames };
  });
  unique(groups, (g) => g.id, 'groups');
  unique(groups.flatMap((g) => g.toolNames), (n) => n, 'group-membership');

  const skills = array(raw['skills'], MANIFEST_CAPS.skills, 'skills').map((item, i): ManifestSkill => {
    const s = record(item, ['id', 'version', 'digest', 'attachment'], `skills[${i}]`);
    return {
      id: text(s['id'], ID_PATTERN, `skills[${i}].id`),
      version: text(s['version'], VERSION_PATTERN, `skills[${i}].version`),
      digest: text(s['digest'], DIGEST_PATTERN, `skills[${i}].digest`),
      attachment: known(text(s['attachment'], ID_PATTERN, `skills[${i}].attachment`), `skills[${i}].attachment`),
    };
  });
  unique(skills, (s) => s.id, 'skills');

  let selector: AgentManifest['selector'] = null;
  if (raw['selector'] !== null) {
    const s = record(raw['selector'], ['name', 'bytes'], 'selector');
    if (s['name'] !== SELECT_TOOL_GROUP) fail('malformed', 'selector.name');
    selector = { name: SELECT_TOOL_GROUP, bytes: count(s['bytes'], DISCOVERY_LIMITS.maxDescriptorBytes * 4, 'selector.bytes') };
  }
  if ((selector !== null) !== (groups.length > 0)) fail('selector-mismatch', 'selector');

  const limits = record(raw['limits'], ['maxSteps', 'maxToolCalls'], 'limits');
  return {
    format: MANIFEST_FORMAT,
    definition: versionRef(raw['definition'], 'definition'),
    attachments,
    tools,
    groups,
    skills,
    selector,
    modelPolicy: versionRef(raw['modelPolicy'], 'modelPolicy'),
    limits: {
      maxSteps: count(limits['maxSteps'], MANIFEST_CAPS.limitValue, 'limits.maxSteps'),
      maxToolCalls: count(limits['maxToolCalls'], MANIFEST_CAPS.limitValue, 'limits.maxToolCalls'),
    },
    terminal: raw['terminal'] as 'text' | 'object',
  };
}
