import assert from 'node:assert/strict';
import test from 'node:test';
import { assembleAgent } from '../../dist/composition/assemble.js';
import { resolveBindings } from '../../dist/composition/bindings.js';
import { createEditingTools } from '../fixtures/local-tools/editing.mjs';
import { validateManifest } from '../../dist/composition/manifest.js';
import {
  BASE_REF,
  ENV_REF,
  createCatalogInput,
  groupToolName,
  readTool,
  unadmittedToolNames,
} from '../fixtures/local-tools/catalog.mjs';

const assembled = (input = createCatalogInput()) => {
  const result = assembleAgent(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const ctx = () => ({ effectKey: 'e1', signal: new AbortController().signal });

test('assembly is ordered, deterministic and records attachment provenance', () => {
  const { manifest } = assembled();
  assert.equal(manifest.tools.length, 101);
  assert.deepEqual(manifest.attachments, [BASE_REF, ENV_REF]);
  assert.equal(manifest.tools[0].name, 'catalog_ping_v1');
  assert.equal(manifest.tools[0].attachment, BASE_REF.id);
  assert.equal(manifest.tools[1].name, groupToolName(1, 1));
  assert.ok(manifest.tools.slice(1).every((t) => t.attachment === ENV_REF.id));
  assert.equal('groups' in manifest, false);
  assert.equal('selector' in manifest, false);
  assert.equal(JSON.stringify(assembled().manifest), JSON.stringify(manifest));
});

test('a cross-attachment name collision refuses the whole assembly', () => {
  const input = createCatalogInput();
  input.contributions[0].tools.push({
    binding: readTool(groupToolName(1, 1)),
    version: '1.0.0',
  });
  const result = assembleAgent(input);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'tool-collision');
});

test('missing or reordered attachments refuse', () => {
  const missing = createCatalogInput();
  missing.contributions.pop();
  assert.equal(assembleAgent(missing).code, 'attachment-mismatch');
  const reordered = createCatalogInput();
  reordered.contributions.reverse();
  assert.equal(assembleAgent(reordered).code, 'attachment-mismatch');
});

test('allowlists narrow only: they drop tools and never add or invent one', () => {
  const keep = ['catalog_ping_v1', groupToolName(2, 1), groupToolName(2, 2)];
  const narrowed = assembled(
    createCatalogInput(
      undefined,
      { allowedTools: keep },
      { taskId: 't', allowedTools: keep.slice(0, 2) },
    ),
  ).manifest;
  assert.deepEqual(
    narrowed.tools.map((t) => t.name),
    keep.slice(0, 2),
  );

  const widened = assembleAgent(
    createCatalogInput(undefined, undefined, {
      taskId: 't',
      allowedTools: [...keep, ...unadmittedToolNames()],
    }),
  );
  assert.equal(widened.ok, false);
  assert.equal(widened.code, 'allowlist-unknown-tool');
});

test('the manifest round-trips through JSON and validation is canonical', () => {
  const { manifest } = assembled();
  const parsed = JSON.parse(JSON.stringify(manifest));
  assert.deepEqual(parsed, manifest);
  const validated = validateManifest(parsed);
  assert.ok(validated.ok);
  assert.equal(JSON.stringify(validated.manifest), JSON.stringify(manifest));
  assert.equal(validateManifest({ ...parsed, extra: 1 }).ok, false);
  assert.equal(
    validateManifest({ ...parsed, groups: [], selector: null }).ok,
    false,
  );
  assert.equal(
    validateManifest({ ...parsed, tools: [...parsed.tools, parsed.tools[0]] })
      .code,
    'duplicate',
  );
  assert.equal(validateManifest(null).ok, false);
});

test('resolveBindings rebuilds identical bindings in a fresh import', async () => {
  const { manifest, bindings } = assembled();
  const carried = JSON.parse(JSON.stringify(manifest));
  const fresh = await import(
    `../../dist/composition/bindings.js?fresh=${Date.now()}`
  );
  const catalog = await import(
    `../fixtures/local-tools/catalog.mjs?fresh=${Date.now()}`
  );
  const counters = {};
  const resolved = fresh.resolveBindings(
    carried,
    catalog.createCatalogInput(counters),
  );
  assert.ok(resolved.ok, JSON.stringify(resolved));
  assert.deepEqual(resolved.manifest, manifest);
  assert.deepEqual(resolved.bindings.names, bindings.names);
  const names = manifest.tools.map((t) => t.name);
  assert.deepEqual(Object.keys(resolved.bindings.toolsFor(names)), names);
  const result = await resolved.bindings.invoke(
    'catalog_ping_v1',
    { key: 'a' },
    ctx(),
  );
  assert.deepEqual(result.outcome, {
    kind: 'ok',
    output: { tool: 'catalog_ping_v1', key: 'a' },
  });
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
  assert.equal(
    resolveBindings({ ...carried(), tools: 'x' }, trusted()).code,
    'invalid-manifest',
  );

  // A changed trusted contract (different description) changes the digest, so the old manifest is refused.
  const changed = trusted();
  changed.contributions[0].tools[0] = {
    binding: readTool('catalog_ping_v1', 'Different description.'),
    version: '1.0.0',
  };
  assert.equal(resolveBindings(carried(), changed).code, 'manifest-mismatch');
});

test('bindings expose only the requested step tools and refuse unadmitted names', async () => {
  const { bindings } = assembled();
  assert.deepEqual(Object.keys(bindings.toolsFor(['catalog_ping_v1'])), [
    'catalog_ping_v1',
  ]);
  assert.throws(
    () => bindings.toolsFor(['select_tool_group_v1']),
    /not admitted/,
  );
  assert.throws(
    () => bindings.toolsFor([unadmittedToolNames()[0]]),
    /not admitted/,
  );
  const refused = await bindings.invoke(
    unadmittedToolNames()[0],
    { key: 'k' },
    ctx(),
  );
  assert.deepEqual(refused.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
});

test('the definition exposes its authorized tool set: every admitted tool, narrowed by allowlists', () => {
  const { manifest } = assembled();
  assert.equal(manifest.tools.length, 101);
  const narrowed = assembled(
    createCatalogInput(undefined, undefined, {
      taskId: 't',
      allowedTools: ['catalog_ping_v1'],
    }),
  ).manifest;
  assert.deepEqual(
    narrowed.tools.map((t) => t.name),
    ['catalog_ping_v1'],
  );
  const empty = assembled(
    createCatalogInput(undefined, { allowedTools: [] }),
  ).manifest;
  assert.deepEqual(empty.tools, []);
});

test('an unauthorized tool name is refused by the invoker before dispatch', async () => {
  const counters = {};
  const { bindings } = assembled(
    createCatalogInput(counters, undefined, {
      taskId: 't',
      allowedTools: ['catalog_ping_v1'],
    }),
  );
  const refused = await bindings.invoke(
    groupToolName(1, 1),
    { key: 'k' },
    ctx(),
  );
  assert.deepEqual(refused.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  assert.equal(counters[groupToolName(1, 1)], undefined);
});

test("a tool terminal must name one of the definition's own write tools", () => {
  const editing = createEditingTools(
    { active: true, editableIds: new Set(['r1']) },
    'r1',
    { r1: { revision: 1, label: 'a' } },
  );
  const write = editing.bindings.find((b) => b.kind === 'write');
  const read = editing.bindings.find((b) => b.kind === 'read');
  const build = (terminal, allowedTools) => {
    const input = createCatalogInput(undefined, {
      terminal,
      ...(allowedTools ? { allowedTools } : {}),
    });
    input.contributions[0].tools.push(
      { binding: write, version: '1.0.0' },
      { binding: read, version: '1.0.0' },
    );
    return assembleAgent(input);
  };
  const accepted = build({ tool: write.name });
  assert.ok(accepted.ok, JSON.stringify(accepted));
  assert.deepEqual(accepted.manifest.terminal, { tool: write.name });
  assert.equal(build({ tool: read.name }).code, 'invalid-terminal');
  assert.equal(build({ tool: 'not_a_tool_v1' }).code, 'invalid-terminal');
  assert.equal(
    build({ tool: write.name }, ['catalog_ping_v1']).code,
    'invalid-terminal',
  );
  assert.equal(build({ tool: write.name, extra: 1 }).ok, false);
  assert.equal(build('text').ok, true);
  const carried = JSON.parse(JSON.stringify(accepted.manifest));
  assert.ok(validateManifest(carried).ok);
  assert.equal(
    validateManifest({ ...carried, terminal: { tool: read.name } }).code,
    'invalid-terminal',
  );
});
