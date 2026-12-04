import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { assembleAgent } from '../../dist/composition/assemble.js';
import { resolveBindings } from '../../dist/composition/bindings.js';
import {
  DISCOVERY_LIMITS, INITIAL_DISCOVERY, SELECT_TOOL_GROUP, planExposure, stageSelection,
} from '../../dist/composition/discovery.js';
import { validateManifest } from '../../dist/composition/manifest.js';
import {
  BASE_REF, ENV_REF, createCatalogContributions, createCatalogInput, groupId, groupToolName, readTool,
  unadmittedToolNames,
} from '../fixtures/local-tools/catalog.mjs';

const assembled = (input = createCatalogInput()) => {
  const result = assembleAgent(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const call = (toolName, input = { key: 'k' }, toolCallId = `c-${toolName}`) => ({ toolCallId, toolName, input });
const select = (id) => call(SELECT_TOOL_GROUP, { groupId: id });
const ctx = () => ({ effectKey: 'e1', signal: new AbortController().signal });

test('assembly is ordered, deterministic and records attachment provenance', () => {
  const { manifest } = assembled();
  assert.equal(manifest.tools.length, 101);
  assert.deepEqual(manifest.attachments, [BASE_REF, ENV_REF]);
  assert.equal(manifest.tools[0].name, 'catalog_ping_v1');
  assert.equal(manifest.tools[0].attachment, BASE_REF.id);
  assert.equal(manifest.tools[1].name, groupToolName(1, 1));
  assert.ok(manifest.tools.slice(1).every((t) => t.attachment === ENV_REF.id));
  assert.equal(manifest.groups.length, 10);
  assert.equal(manifest.selector.name, SELECT_TOOL_GROUP);
  assert.equal(JSON.stringify(assembled().manifest), JSON.stringify(manifest));
});

test('a cross-attachment name collision refuses the whole assembly', () => {
  const input = createCatalogInput();
  input.contributions[0].tools.push({ binding: readTool(groupToolName(1, 1)), version: '1.0.0' });
  const result = assembleAgent(input);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'tool-collision');
});

test('missing, reordered or re-versioned attachments and reserved or colliding ids refuse', () => {
  const missing = createCatalogInput();
  missing.contributions.pop();
  assert.equal(assembleAgent(missing).code, 'attachment-mismatch');
  const reordered = createCatalogInput();
  reordered.contributions.reverse();
  assert.equal(assembleAgent(reordered).code, 'attachment-mismatch');
  const reserved = createCatalogInput();
  reserved.contributions[0].tools.push({ binding: readTool('select_tool_group_v1'), version: '1.0.0' });
  assert.equal(assembleAgent(reserved).code, 'reserved-name');
  const groupClash = createCatalogInput();
  groupClash.contributions[0].groups = [{ id: groupId(1), label: 'x', toolNames: ['catalog_ping_v1'] }];
  assert.equal(assembleAgent(groupClash).code, 'group-collision');
  const foreign = createCatalogInput();
  foreign.contributions[0].groups = [{ id: 'lend', label: 'x', toolNames: [groupToolName(1, 1)] }];
  assert.equal(assembleAgent(foreign).code, 'group-unknown-tool');
});

test('allowlists narrow only: they drop tools and never add or invent one', () => {
  const keep = ['catalog_ping_v1', groupToolName(2, 1), groupToolName(2, 2)];
  const narrowed = assembled(createCatalogInput(undefined, { allowedTools: keep }, { taskId: 't', allowedTools: keep.slice(0, 2) })).manifest;
  assert.deepEqual(narrowed.tools.map((t) => t.name), keep.slice(0, 2));
  assert.deepEqual(narrowed.groups, [{ id: groupId(2), label: 'Group 2', attachment: ENV_REF.id, toolNames: [groupToolName(2, 1)] }]);

  const widened = assembleAgent(createCatalogInput(undefined, undefined, { taskId: 't', allowedTools: [...keep, ...unadmittedToolNames()] }));
  assert.equal(widened.ok, false);
  assert.equal(widened.code, 'allowlist-unknown-tool');

  const noGroups = assembled(createCatalogInput(undefined, undefined, { taskId: 't', allowedTools: ['catalog_ping_v1'] })).manifest;
  assert.equal(noGroups.selector, null);
  assert.deepEqual(planExposure(noGroups, INITIAL_DISCOVERY).names, ['catalog_ping_v1']);
});

test('the manifest round-trips through JSON and validation is canonical', () => {
  const { manifest } = assembled();
  const parsed = JSON.parse(JSON.stringify(manifest));
  assert.deepEqual(parsed, manifest);
  const validated = validateManifest(parsed);
  assert.ok(validated.ok);
  assert.equal(JSON.stringify(validated.manifest), JSON.stringify(manifest));
  assert.equal(validateManifest({ ...parsed, extra: 1 }).ok, false);
  assert.equal(validateManifest({ ...parsed, tools: [...parsed.tools, parsed.tools[0]] }).code, 'duplicate');
  assert.equal(validateManifest(null).ok, false);
});

test('resolveBindings rebuilds identical bindings in a fresh import', async () => {
  const { manifest, bindings } = assembled();
  const carried = JSON.parse(JSON.stringify(manifest));
  const fresh = await import(`../../dist/composition/bindings.js?fresh=${Date.now()}`);
  const catalog = await import(`../fixtures/local-tools/catalog.mjs?fresh=${Date.now()}`);
  const counters = {};
  const resolved = fresh.resolveBindings(carried, catalog.createCatalogInput(counters));
  assert.ok(resolved.ok, JSON.stringify(resolved));
  assert.deepEqual(resolved.manifest, manifest);
  assert.deepEqual(resolved.bindings.names, bindings.names);
  const names = planExposure(manifest, INITIAL_DISCOVERY).names;
  assert.deepEqual(Object.keys(resolved.bindings.toolsFor(names)), names);
  const result = await resolved.bindings.invoke('catalog_ping_v1', { key: 'a' }, ctx());
  assert.deepEqual(result.outcome, { kind: 'ok', output: { tool: 'catalog_ping_v1', key: 'a' } });
  assert.equal(counters.catalog_ping_v1, 1);
});

test('resolveBindings refuses an added tool, a different version or digest, and malformed data', () => {
  const { manifest } = assembled();
  const carried = () => JSON.parse(JSON.stringify(manifest));
  const trusted = () => createCatalogInput();
  assert.ok(resolveBindings(carried(), trusted()).ok);

  const added = carried();
  added.tools.push({ ...added.tools[0], name: 'extra_tool_v1' });
  assert.equal(resolveBindings(added, trusted()).code, 'manifest-mismatch');
  const version = carried();
  version.tools[0].version = '2.0.0';
  assert.equal(resolveBindings(version, trusted()).code, 'manifest-mismatch');
  const digest = carried();
  digest.tools[3].digest = 'f'.repeat(64);
  assert.equal(resolveBindings(digest, trusted()).code, 'manifest-mismatch');
  const policy = carried();
  policy.modelPolicy.version = '9';
  assert.equal(resolveBindings(policy, trusted()).code, 'manifest-mismatch');
  assert.equal(resolveBindings({ ...carried(), tools: 'x' }, trusted()).code, 'invalid-manifest');

  // A changed trusted contract (different description) changes the digest, so the old manifest is refused.
  const changed = trusted();
  changed.contributions[0].tools[0] = { binding: readTool('catalog_ping_v1', 'Different description.'), version: '1.0.0' };
  assert.equal(resolveBindings(carried(), changed).code, 'manifest-mismatch');
});

test('bindings expose only the requested step tools and refuse unadmitted names', async () => {
  const { bindings } = assembled();
  assert.deepEqual(Object.keys(bindings.toolsFor(['catalog_ping_v1', SELECT_TOOL_GROUP])), ['catalog_ping_v1', SELECT_TOOL_GROUP]);
  assert.equal('execute' in bindings.toolsFor([SELECT_TOOL_GROUP])[SELECT_TOOL_GROUP], false);
  assert.throws(() => bindings.toolsFor([unadmittedToolNames()[0]]), /not admitted/);
  const refused = await bindings.invoke(unadmittedToolNames()[0], { key: 'k' }, ctx());
  assert.deepEqual(refused.outcome, { kind: 'recoverable', code: 'unknown-tool' });
});

test('discovery: base tools plus a singleton selector, one group at a time, within budget', () => {
  const { manifest } = assembled();
  const first = planExposure(manifest, INITIAL_DISCOVERY);
  assert.ok(first.ok);
  assert.deepEqual(first.names, ['catalog_ping_v1', SELECT_TOOL_GROUP]);
  assert.equal(first.names.filter((n) => n === SELECT_TOOL_GROUP).length, 1);

  const staged = stageSelection(manifest, INITIAL_DISCOVERY, [select(groupId(3))]);
  assert.ok(staged.ok);
  // Staging takes effect next step: the current exposure is unchanged until the state is applied.
  assert.deepEqual(planExposure(manifest, INITIAL_DISCOVERY).names, first.names);
  const next = planExposure(manifest, staged.state);
  assert.equal(next.names.length, 12);
  assert.ok(next.names.every((n) => n === 'catalog_ping_v1' || n === SELECT_TOOL_GROUP || n.startsWith('cat_g03_')));
  assert.ok(next.descriptorBytes <= DISCOVERY_LIMITS.maxDescriptorBytes);

  // The next selection replaces the previous group; it never accumulates.
  const second = stageSelection(manifest, staged.state, [select(groupId(4)), call(groupToolName(3, 1))]);
  assert.ok(second.ok);
  const replaced = planExposure(manifest, second.state).names;
  assert.ok(replaced.some((n) => n.startsWith('cat_g04_')) && !replaced.some((n) => n.startsWith('cat_g03_')));
});

test('discovery refuses a hidden call anywhere in the batch, unknown or repeated selections and limits', () => {
  const { manifest } = assembled();
  const hidden = stageSelection(manifest, INITIAL_DISCOVERY, [select(groupId(1)), call(groupToolName(1, 1), { key: 'k' }, 'h1')]);
  assert.deepEqual(hidden, { ok: false, code: 'hidden-call', toolCallId: 'h1' });
  assert.equal(stageSelection(manifest, INITIAL_DISCOVERY, [call(unadmittedToolNames()[0])]).code, 'hidden-call');

  assert.equal(stageSelection(manifest, INITIAL_DISCOVERY, [select('group_99')]).code, 'invalid-selection');
  assert.equal(stageSelection(manifest, INITIAL_DISCOVERY, [call(SELECT_TOOL_GROUP, { groupId: 'group_01', extra: 1 })]).code, 'invalid-selection');
  assert.equal(stageSelection(manifest, INITIAL_DISCOVERY, [select(groupId(1)), select(groupId(2))]).code, 'multiple-selections');

  const one = stageSelection(manifest, INITIAL_DISCOVERY, [select(groupId(1))]);
  assert.equal(stageSelection(manifest, one.state, [select(groupId(1))]).code, 'already-selected');
  const two = stageSelection(manifest, one.state, [select(groupId(2))]);
  assert.ok(two.ok);
  assert.equal(stageSelection(manifest, two.state, [select(groupId(3))]).code, 'selection-limit');
});

test('exposure over 16 descriptors or 16 KiB is refused at assembly, never truncated', () => {
  const many = createCatalogInput();
  for (let i = 0; i < 16; i += 1) many.contributions[0].tools.push({ binding: readTool(`extra_base_${i}_v1`), version: '1.0.0' });
  const tooMany = assembleAgent(many);
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.code, 'too-many-descriptors');

  const bigGroup = createCatalogInput();
  const names = Array.from({ length: 16 }, (_, i) => `big_${i}_v1`);
  bigGroup.contributions[1].tools.push(...names.map((n) => ({ binding: readTool(n), version: '1.0.0' })));
  bigGroup.contributions[1].groups.push({ id: 'big', label: 'Big', toolNames: names });
  assert.equal(assembleAgent(bigGroup).code, 'too-many-descriptors');

  const heavy = createCatalogInput();
  for (let i = 0; i < 4; i += 1) {
    heavy.contributions[0].tools.push({ binding: readTool(`heavy_${i}_v1`, 'x'.repeat(5000)), version: '1.0.0' });
  }
  const tooLarge = assembleAgent(heavy);
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.code, 'descriptors-too-large');

  // Exactly 16 descriptors fits (no groups, so no selector); the 17th is refused.
  const exactly = (count) => {
    const input = createCatalogInput();
    input.contributions[1].groups = [];
    input.contributions[1].tools = Array.from({ length: count - 1 }, (_, i) => ({ binding: readTool(`flat_${i}_v1`), version: '1.0.0' }));
    return assembleAgent(input);
  };
  assert.ok(exactly(16).ok);
  assert.equal(exactly(17).code, 'too-many-descriptors');
});

test('an empty catalog omits the selector and exposes nothing', () => {
  const input = createCatalogInput(undefined, { allowedTools: [] });
  const result = assembleAgent(input);
  assert.ok(result.ok);
  assert.equal(result.manifest.selector, null);
  assert.deepEqual(result.manifest.groups, []);
  assert.deepEqual(planExposure(result.manifest, INITIAL_DISCOVERY), { ok: true, names: [], descriptorBytes: 0 });
  assert.equal(stageSelection(result.manifest, INITIAL_DISCOVERY, [select(groupId(1))]).code, 'hidden-call');
});

test('the 101-tool catalog needs no inputs the model could use to select an unadmitted group', () => {
  const { bindings } = assembled();
  const selectorSchema = bindings.toolsFor([SELECT_TOOL_GROUP])[SELECT_TOOL_GROUP].inputSchema;
  assert.ok(selectorSchema.safeParse({ groupId: groupId(10) }).success);
  assert.equal(selectorSchema.safeParse({ groupId: 'group_11' }).success, false);
  assert.ok(z.toJSONSchema(selectorSchema).properties.groupId.enum.length === 10);
  assert.equal(createCatalogContributions()[1].tools.length, 100);
});
