import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Synthetic inputs and an in-process model only. Fail unexpected fetches.
// This is an application-level tripwire, not OS-level network containment.
globalThis.fetch = async () => {
  throw new Error('Specimen forbids network fetch');
};
const {
  Workspace,
  LocalFilesystem,
  CompositeFilesystem,
  createWorkspaceTools,
  WORKSPACE_TOOLS,
} = await import('@mastra/core/workspace');
const { Knowledge, knowledgeMemoryScopes } =
  await import('@mastra/core/knowledge');
const { InMemoryStore } = await import('@mastra/core/storage');
const { Agent } = await import('@mastra/core/agent');
const { MockLanguageModelV4 } = await import('ai/test');

const F = WORKSPACE_TOOLS.FILESYSTEM;
const original = 'Steve trusts Bob.\n';
const revised = 'Steve distrusts Bob.\n';
const unique = 'READ_SENTINEL_NORTHERN_PIER_81';
const info = (name, value) =>
  console.log(`OBS ${name}: ${JSON.stringify(value)}`);
const serialized = (value) => JSON.stringify(value);
const contains = (value, text) =>
  assert.ok(serialized(value).includes(text), `Missing ${text}`);
const excludes = (value, text) =>
  assert.ok(!serialized(value).includes(text), `Unexpected ${text}`);

async function invoke(tools, name, input, context = {}) {
  assert.ok(tools[name]?.execute, `Missing native tool: ${name}`);
  return tools[name].execute(input, context);
}

// Some workspace tools return a diagnostic string rather than throwing.
// Verify the actual side effect, not just the error shape.
async function attempt(label, fn) {
  try {
    const result = await fn();
    info(label, { returned: result });
    return { result };
  } catch (error) {
    info(label, { threw: error.message });
    return { error };
  }
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-mastra-fixture-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const story = join(root, 'story');
  const source = join(root, 'source');
  const foreign = join(root, 'foreign');
  for (const dir of [story, source, foreign]) await mkdir(dir);
  await mkdir(join(story, 'characters'));
  await writeFile(join(story, 'characters/steve.md'), original);
  await writeFile(join(source, 'steve.md'), original);
  const long = Array.from({ length: 50_000 }, (_, i) =>
    i === 349
      ? unique
      : `line-${String(i + 1).padStart(5, '0')} ${'x'.repeat(36)}`,
  ).join('\n');
  await writeFile(join(source, 'legends.md'), long);
  await writeFile(join(foreign, 'secret.md'), 'FOREIGN_SENTINEL_ONLY');
  await writeFile(join(story, 'duplicate.md'), 'same same\n');
  const local = new LocalFilesystem({ basePath: story });
  const reference = new LocalFilesystem({ basePath: source, readOnly: true });
  const filesystem = new CompositeFilesystem({
    mounts: { '/story': local, '/reference': reference },
  });
  const workspace = new Workspace({
    id: 'specimen-workspace',
    filesystem,
    bm25: true,
    tools: { [F.EDIT_FILE]: { requireReadBeforeWrite: true } },
  });
  t.after(() => workspace.destroy());
  await workspace.init();
  const tools = await createWorkspaceTools(workspace);
  return {
    root,
    story,
    source,
    foreign,
    local,
    workspace,
    tools,
    longBytes: Buffer.byteLength(long),
  };
}

test(
  'native workspace: mounted views, range read, write, edit, live grep and read-only source',
  { timeout: 45_000 },
  async (t) => {
    const { story, source, local, tools, longBytes } = await fixture(t);
    info('workspace-tool-names', Object.keys(tools));
    assert.ok(
      !Object.keys(tools).some((name) =>
        /execute_command|computer_|browser_/.test(name),
      ),
    );
    const listing = await invoke(tools, F.LIST_FILES, {
      path: '/',
      maxDepth: 2,
    });
    contains(listing, 'story');
    contains(listing, 'reference');
    excludes(listing, 'FOREIGN_SENTINEL_ONLY');
    const excerpt = await invoke(tools, F.READ_FILE, {
      path: '/reference/legends.md',
      offset: 350,
      limit: 1,
      showLineNumbers: true,
    });
    contains(excerpt, unique);
    excludes(excerpt, 'line-00001');
    info('large-file-bounded-read', {
      sourceBytes: longBytes,
      resultJsonBytes: Buffer.byteLength(serialized(excerpt)),
      excerpt,
    });
    const path = '/story/characters/steve.md';
    await attempt('edit-before-read', () =>
      invoke(tools, F.EDIT_FILE, {
        path,
        old_string: 'trusts',
        new_string: 'distrusts',
        replace_all: false,
      }),
    );
    assert.equal(
      await readFile(join(story, 'characters/steve.md'), 'utf8'),
      original,
    );
    contains(
      await invoke(tools, F.READ_FILE, { path, showLineNumbers: true }),
      'Steve trusts Bob.',
    );
    await invoke(tools, F.EDIT_FILE, {
      path,
      old_string: 'trusts',
      new_string: 'distrusts',
      replace_all: false,
    });
    assert.equal(
      await readFile(join(story, 'characters/steve.md'), 'utf8'),
      revised,
    );
    contains(
      await invoke(tools, F.READ_FILE, { path, showLineNumbers: true }),
      'Steve distrusts Bob.',
    );
    assert.equal(await readFile(join(source, 'steve.md'), 'utf8'), original);
    const hit = await invoke(tools, F.GREP, {
      path: '/story',
      pattern: 'Steve distrusts Bob',
      contextLines: 0,
    });
    contains(hit, 'steve.md');
    info('live-grep-after-edit', hit);
    await invoke(tools, F.WRITE_FILE, {
      path: '/story/manuscript/0002.md',
      content: 'The fish demanded a contract.',
      overwrite: false,
    });
    assert.equal(
      await readFile(join(story, 'manuscript/0002.md'), 'utf8'),
      'The fish demanded a contract.',
    );
    await invoke(tools, F.READ_FILE, {
      path: '/story/duplicate.md',
      showLineNumbers: true,
    });
    await attempt('ambiguous-edit', () =>
      invoke(tools, F.EDIT_FILE, {
        path: '/story/duplicate.md',
        old_string: 'same',
        new_string: 'changed',
        replace_all: false,
      }),
    );
    assert.equal(
      await readFile(join(story, 'duplicate.md'), 'utf8'),
      'same same\n',
    );
    await attempt('read-only-mount-write', () =>
      invoke(tools, F.WRITE_FILE, {
        path: '/reference/steve.md',
        content: 'Unauthorized replacement',
        overwrite: true,
      }),
    );
    assert.equal(await readFile(join(source, 'steve.md'), 'utf8'), original);
    await assert.rejects(() =>
      local.readFile('../foreign/secret.md', { encoding: 'utf-8' }),
    );
    await local.moveFile('characters/steve.md', 'characters/stephen.md');
    assert.equal(
      await readFile(join(story, 'characters/stephen.md'), 'utf8'),
      revised,
    );
    await assert.rejects(() =>
      readFile(join(story, 'characters/steve.md'), 'utf8'),
    );
    // Native rename is a filesystem operation, not a proof of stable collection identity.
  },
);

test(
  'native workspace: index freshness is distinct from live file search',
  { timeout: 45_000 },
  async (t) => {
    const { workspace, tools } = await fixture(t);
    const path = '/story/obsolete.md';
    const old = 'luminousbeacon';
    await invoke(tools, F.WRITE_FILE, { path, content: old, overwrite: false });
    await workspace.index(path, old);
    const before = await workspace.search(old, { mode: 'bm25', topK: 5 });
    assert.ok(
      before.length > 0,
      'Initial BM25 index did not return seeded document',
    );
    await invoke(tools, F.READ_FILE, { path, showLineNumbers: true });
    await invoke(tools, F.EDIT_FILE, {
      path,
      old_string: old,
      new_string: 'dimlantern',
      replace_all: false,
    });
    const liveNew = await invoke(tools, F.GREP, {
      path: '/story',
      pattern: 'dimlantern',
      contextLines: 0,
    });
    contains(liveNew, 'obsolete.md');
    const afterEdit = await workspace.search(old, { mode: 'bm25', topK: 5 });
    await invoke(tools, F.DELETE, { path, recursive: false });
    const liveAfterDelete = await invoke(tools, F.GREP, {
      path: '/story',
      pattern: 'dimlantern',
      contextLines: 0,
    });
    excludes(liveAfterDelete, 'obsolete.md');
    const afterDelete = await workspace.search(old, { mode: 'bm25', topK: 5 });
    // Observe the gap instead of asserting that an upstream defect must remain present.
    info('index-freshness', {
      initialHits: before.length,
      afterEditHits: afterEdit.length,
      afterDeleteHits: afterDelete.length,
      liveAfterDelete,
    });
  },
);

test(
  'native Knowledge: scopes, Markdown pages, lookup, live revision and expected-version conflict',
  { timeout: 45_000 },
  async () => {
    const knowledge = new Knowledge({
      id: 'specimen-knowledge',
      storage: new InMemoryStore(),
      scopes: knowledgeMemoryScopes({ org: false }),
      tools: true,
    });
    const alice = {
      agent: { resourceId: 'alice', agentId: 'specimen-writer' },
    };
    const bob = { agent: { resourceId: 'bob', agentId: 'specimen-reader' } };
    const seed = await knowledge.upsertPage({
      scope: 'resource:alice',
      path: 'steve',
      name: 'Steve',
      body: 'Steve trusts Bob. tideproofmarker',
      author: 'specimen',
    });
    const ref = 'resource:alice#steve';
    const tools = knowledge.createTools({ read: true, write: true });
    const read = await invoke(tools, 'knowledge_read', { page: ref }, alice);
    contains(read, 'tideproofmarker');
    const ownSearch = await invoke(
      tools,
      'knowledge_search',
      { query: 'tideproofmarker' },
      alice,
    );
    contains(ownSearch, ref);
    const otherSearch = await invoke(
      tools,
      'knowledge_search',
      { query: 'tideproofmarker' },
      bob,
    );
    excludes(otherSearch, ref);
    const denied = await attempt('foreign-knowledge-read', () =>
      invoke(tools, 'knowledge_read', { page: ref }, bob),
    );
    assert.ok(
      denied.error || !serialized(denied.result).includes('tideproofmarker'),
    );
    const oldVersion = seed.page.version;
    await invoke(
      tools,
      'knowledge_page',
      {
        op: 'write',
        page: ref,
        body: 'Steve distrusts Bob. tideproofmarker',
        expectedVersion: oldVersion,
      },
      alice,
    );
    contains(
      await invoke(tools, 'knowledge_read', { page: ref }, alice),
      'Steve distrusts Bob.',
    );
    await attempt('stale-knowledge-write', () =>
      invoke(
        tools,
        'knowledge_page',
        {
          op: 'write',
          page: ref,
          body: 'STALE_OVERWRITE',
          expectedVersion: oldVersion,
        },
        alice,
      ),
    );
    const after = await invoke(tools, 'knowledge_read', { page: ref }, alice);
    contains(after, 'Steve distrusts Bob.');
    excludes(after, 'STALE_OVERWRITE');
    info('knowledge-version-observation', {
      initial: oldVersion,
      latest: after,
      readSchema: tools.knowledge_read.inputSchema,
    });
    // InMemoryStore is NOT durable storage. This proves neither edition capture nor atomic multi-document publication.
  },
);

test(
  'native Mastra agent + pinned AI SDK v7: repeated scoped reads and edit in actual provider requests',
  { timeout: 60_000 },
  async (t) => {
    const { story, workspace } = await fixture(t);
    const calls = [];
    const path = '/story/characters/steve.md';
    const steps = [
      [F.READ_FILE, { path, offset: 1, limit: 1, showLineNumbers: true }],
      [F.READ_FILE, { path, offset: 1, limit: 1, showLineNumbers: true }],
      [
        F.EDIT_FILE,
        {
          path,
          old_string: 'trusts',
          new_string: 'distrusts',
          replace_all: false,
        },
      ],
      [F.READ_FILE, { path, offset: 1, limit: 1, showLineNumbers: true }],
    ];
    const usage = {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 20, reasoning: undefined },
    };
    function next(options) {
      calls.push({
        prompt: options.prompt,
        tools: (options.tools ?? []).map((tool) => tool.name),
      });
      const n = calls.length;
      assert.ok(n <= steps.length + 1, 'Unexpected additional model send');
      if (n <= steps.length) {
        const [toolName, input] = steps[n - 1];
        assert.ok(
          calls.at(-1).tools.includes(toolName),
          `Missing agent tool ${toolName}`,
        );
        return {
          part: {
            type: 'tool-call',
            toolCallId: `call-${n}`,
            toolName,
            input: serialized(input),
          },
          reason: 'tool-calls',
        };
      }
      return {
        part: { type: 'text', text: 'specimen-finished' },
        reason: 'stop',
      };
    }
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        const { part, reason } = next(options);
        return {
          content: [part],
          finishReason: { unified: reason, raw: reason },
          usage,
          warnings: [],
        };
      },
      doStream: async (options) => {
        const { part, reason } = next(options);
        const chunks = [
          { type: 'stream-start', warnings: [] },
          {
            type: 'response-metadata',
            id: `response-${calls.length}`,
            modelId: 'mock-model-id',
            timestamp: new Date(0),
          },
        ];
        if (part.type === 'tool-call') chunks.push(part);
        else
          chunks.push(
            { type: 'text-start', id: 'text-1' },
            { type: 'text-delta', id: 'text-1', delta: part.text },
            { type: 'text-end', id: 'text-1' },
          );
        chunks.push({
          type: 'finish',
          finishReason: { unified: reason, raw: reason },
          usage,
        });
        return {
          stream: new ReadableStream({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
              controller.close();
            },
          }),
        };
      },
    });
    const agent = new Agent({
      id: 'specimen-agent',
      name: 'Specimen writer',
      instructions: 'Edit only the synthetic story workspace.',
      model,
      workspace,
      errorProcessorDefaults: false,
    });
    const result = await agent.generate(
      'Read Steve twice, edit his record, then read the result.',
      { maxSteps: 5, maxRetries: 0 },
    );
    assert.equal(result.text, 'specimen-finished');
    assert.equal(calls.length, 5);
    assert.equal(
      await readFile(join(story, 'characters/steve.md'), 'utf8'),
      revised,
    );
    contains(calls[1].prompt, 'Steve trusts Bob.');
    contains(calls[4].prompt, 'Steve distrusts Bob.');
    info(
      'actual-model-requests',
      calls.map(({ prompt, tools }, index) => {
        const text = serialized(prompt);
        return {
          step: index + 1,
          jsonBytes: Buffer.byteLength(text),
          oldTextOccurrences: text.split('Steve trusts Bob.').length - 1,
          newTextOccurrences: text.split('Steve distrusts Bob.').length - 1,
          roles: prompt.map((message) => message.role),
          tools,
        };
      }),
    );
    // Only synthetic text is logged. Preserve exact request shapes for independent inspection.
    info('actual-last-model-prompt', calls.at(-1).prompt);
  },
);
