// Wave V Mastra reuse specimen, second pass (2026-12-05). Provider-free discriminators that can change an
// architectural decision. Real installed Mastra mechanisms only; the only fake is the AI SDK V4 mock model.
// Every OBS line is evidence; asserts pin only what the test controls (fixture), not upstream behavior we
// are trying to measure. Synthetic story data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  utimes,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const { MockMemory } = await import('@mastra/core/memory');
const { Agent } = await import('@mastra/core/agent');
const { RequestContext } = await import('@mastra/core/request-context');
const { createTool } = await import('@mastra/core/tools');
const { MockLanguageModelV4 } = await import('ai/test');
const { APICallError } = await import('ai');
const { z } = await import('zod');

const F = WORKSPACE_TOOLS.FILESYSTEM;
const info = (name, value) =>
  console.log(`OBS ${name}: ${JSON.stringify(value)}`);
const s = (value) => JSON.stringify(value);
const count = (hay, needle) => s(hay).split(needle).length - 1;
const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

async function attempt(label, fn) {
  try {
    const result = await fn();
    info(label, { returned: result });
    return { result };
  } catch (error) {
    info(label, { threw: String(error?.message ?? error).slice(0, 400) });
    return { error };
  }
}

/**
 * Scripted AI SDK V4 mock. `script(callIndex, options)` returns a tool call `{tool, input}`, `{text}`,
 * or throws. Every physical send is recorded: this is the place a funded dispatch authority would sit.
 */
function scriptedModel(label, script) {
  const calls = [];
  const respond = (options) => {
    calls.push({
      prompt: options.prompt,
      tools: (options.tools ?? []).map((t) => t.name),
      abort: Boolean(options.abortSignal),
    });
    return script(calls.length, options);
  };
  const toParts = (r) =>
    r.tool
      ? {
          content: [
            {
              type: 'tool-call',
              toolCallId: `${label}-call-${calls.length}`,
              toolName: r.tool,
              input: s(r.input),
            },
          ],
          reason: 'tool-calls',
        }
      : { content: [{ type: 'text', text: r.text }], reason: 'stop' };
  const model = new MockLanguageModelV4({
    modelId: `${label}-mock`,
    doGenerate: async (options) => {
      const { content, reason } = toParts(await respond(options));
      return {
        content,
        finishReason: { unified: reason, raw: reason },
        usage,
        warnings: [],
      };
    },
    doStream: async (options) => {
      const { content, reason } = toParts(await respond(options));
      const chunks = [
        { type: 'stream-start', warnings: [] },
        {
          type: 'response-metadata',
          id: `${label}-r${calls.length}`,
          modelId: `${label}-mock`,
          timestamp: new Date(0),
        },
      ];
      for (const part of content) {
        if (part.type === 'tool-call') chunks.push(part);
        else
          chunks.push(
            { type: 'text-start', id: 't' },
            { type: 'text-delta', id: 't', delta: part.text },
            { type: 'text-end', id: 't' },
          );
      }
      chunks.push({
        type: 'finish',
        finishReason: { unified: reason, raw: reason },
        usage,
      });
      return {
        stream: new ReadableStream({
          start(c) {
            for (const x of chunks) c.enqueue(x);
            c.close();
          },
        }),
      };
    },
  });
  return { model, calls };
}

async function storyDir(t) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-mastra-x-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const d of ['story/characters', 'reference', 'other-story'])
    await mkdir(join(root, d), { recursive: true });
  await writeFile(
    join(root, 'story/characters/steve.md'),
    'Steve trusts Bob.\n',
  );
  await writeFile(
    join(root, 'reference/lagoon.md'),
    'The lagoon tide turns at dusk. tidelore\n',
  );
  await writeFile(
    join(root, 'other-story/secret.md'),
    'OTHER_STORY_SENTINEL\n',
  );
  return root;
}

// ---------------------------------------------------------------------------------------------------------
// X1. Concurrency custody of native file tools: external change between read and edit; concurrent edits.
test(
  'X1 native edit refuses stale writes after an external change; concurrent tool edits serialize',
  { timeout: 30_000 },
  async (t) => {
    const root = await storyDir(t);
    const ws = new Workspace({
      id: 'x1',
      filesystem: new LocalFilesystem({ basePath: join(root, 'story') }),
      tools: { [F.EDIT_FILE]: { requireReadBeforeWrite: true } },
    });
    t.after(() => ws.destroy());
    await ws.init();
    const tools = await createWorkspaceTools(ws);
    const path = 'characters/steve.md'; // standalone (unmounted) LocalFilesystem: relative paths
    await tools[F.READ_FILE].execute({ path }, {});
    // Another writer (another task, a human editor) changes the file after the agent read it.
    await writeFile(
      join(root, 'story/characters/steve.md'),
      'Steve trusts Bob. Bob owes Steve.\n',
    );
    const future = new Date(Date.now() + 5000);
    await utimes(join(root, 'story/characters/steve.md'), future, future);
    const stale = await attempt('x1-edit-after-external-change', () =>
      tools[F.EDIT_FILE].execute(
        { path, old_string: 'trusts', new_string: 'distrusts' },
        {},
      ),
    );
    info(
      'x1-file-after-stale-edit',
      await readFile(join(root, 'story/characters/steve.md'), 'utf8'),
    );
    // Two concurrent tool edits from one factory (same process).
    await tools[F.READ_FILE].execute({ path }, {});
    const [a, b] = await Promise.allSettled([
      tools[F.EDIT_FILE].execute(
        {
          path,
          old_string: 'Bob owes Steve.',
          new_string: 'Bob owes Steve 3 coins.',
        },
        {},
      ),
      tools[F.EDIT_FILE].execute(
        { path, old_string: 'Steve trusts', new_string: 'Steve fears' },
        {},
      ),
    ]);
    info('x1-concurrent-edits', {
      a: a.status === 'fulfilled' ? a.value : String(a.reason?.message),
      b: b.status === 'fulfilled' ? b.value : String(b.reason?.message),
      final: await readFile(join(root, 'story/characters/steve.md'), 'utf8'),
    });
    // A second, independent tool factory (another process stands in) has its own read tracker and lock.
    const other = await createWorkspaceTools(ws);
    await attempt('x1-second-factory-edit-without-own-read', () =>
      other[F.EDIT_FILE].execute(
        { path, old_string: 'Steve', new_string: 'Stephen' },
        {},
      ),
    );
    assert.ok(stale.error || typeof stale.result === 'string');
  },
);

// ---------------------------------------------------------------------------------------------------------
// X2. Minimal custom filesystem provider as the integration seam (a document store stands in), mounted next
// to a read-only reference provider; the unmodified native tool set runs over it.
class MapFilesystem {
  constructor({ id, files = {}, readOnly = false }) {
    this.id = id;
    this.name = 'MapFilesystem';
    this.provider = 'offscreen-specimen-map';
    this.readOnly = readOnly;
    this.files = new Map(
      Object.entries(files).map(([p, body]) => [
        norm(p),
        { body, rev: 1, mtime: new Date(1_000) },
      ]),
    );
    this.ops = [];
  }
  #log(op, path) {
    this.ops.push(`${op} ${path}`);
  }
  #deny(op, p) {
    if (this.readOnly)
      throw new Error(`Permission denied: ${op} (read-only) ${p}`);
  }
  async readFile(p) {
    this.#log('read', p);
    const f = this.files.get(norm(p));
    if (!f) throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
    return f.body;
  }
  async writeFile(p, content, opts = {}) {
    this.#deny('writeFile', p);
    this.#log('write', p);
    const k = norm(p);
    const prev = this.files.get(k);
    if (prev && opts.overwrite === false)
      throw Object.assign(new Error(`EEXIST ${p}`), { code: 'EEXIST' });
    this.files.set(k, {
      body: String(content),
      rev: (prev?.rev ?? 0) + 1,
      mtime: new Date(Date.now()),
    });
  }
  async appendFile(p, c) {
    this.#deny('appendFile', p);
    const f = this.files.get(norm(p));
    await this.writeFile(p, (f?.body ?? '') + c);
  }
  async deleteFile(p) {
    this.#deny('deleteFile', p);
    this.#log('delete', p);
    if (!this.files.delete(norm(p)))
      throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
  }
  async copyFile(a, b) {
    this.#deny('copyFile', b);
    await this.writeFile(b, await this.readFile(a));
  }
  async moveFile(a, b) {
    this.#deny('moveFile', a);
    await this.copyFile(a, b);
    await this.deleteFile(a);
  }
  async mkdir() {
    this.#deny('mkdir', '');
  }
  async rmdir() {
    this.#deny('rmdir', '');
  }
  async readdir(p, opts = {}) {
    this.#log('readdir', p);
    const base = norm(p);
    const seen = new Map();
    for (const k of this.files.keys()) {
      if (base !== '/' && !k.startsWith(base + '/')) continue;
      const rest = k.slice(base === '/' ? 1 : base.length + 1).split('/');
      const name = rest[0];
      const isDir = rest.length > 1;
      if (!seen.has(name))
        seen.set(name, {
          name,
          type: isDir ? 'directory' : 'file',
          ...(isDir ? {} : { size: this.files.get(k).body.length }),
        });
    }
    return [...seen.values()];
  }
  async exists(p) {
    const k = norm(p);
    return (
      this.files.has(k) ||
      k === '/' ||
      [...this.files.keys()].some((x) => x.startsWith(k + '/'))
    );
  }
  async stat(p) {
    const k = norm(p);
    const f = this.files.get(k);
    if (f)
      return {
        name: k.split('/').pop(),
        path: k,
        type: 'file',
        size: Buffer.byteLength(f.body),
        createdAt: f.mtime,
        modifiedAt: f.mtime,
      };
    if (await this.exists(k))
      return {
        name: k.split('/').pop() || '/',
        path: k,
        type: 'directory',
        size: 0,
        createdAt: new Date(0),
        modifiedAt: new Date(0),
      };
    throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
  }
  getInfo() {
    return {
      id: this.id,
      name: this.name,
      provider: this.provider,
      readOnly: this.readOnly,
    };
  }
}
function norm(p) {
  const x = ('/' + String(p)).replace(/\/+/g, '/').replace(/\/$/, '');
  return x === '' ? '/' : x;
}

test(
  'X2 native tool set over a minimal custom provider (document store seam) with read-only mounted source',
  { timeout: 30_000 },
  async (t) => {
    const drafts = new MapFilesystem({
      id: 'drafts',
      files: {
        '/characters/steve.md': 'Steve trusts Bob.\n',
        '/manuscript/0001.md': 'Dusk at the lagoon.\n',
      },
    });
    const library = new MapFilesystem({
      id: 'library',
      readOnly: true,
      files: { '/legends/tide.md': 'The tide remembers. tidelore\n' },
    });
    const ws = new Workspace({
      id: 'x2',
      filesystem: new CompositeFilesystem({
        mounts: { '/drafts': drafts, '/library': library },
      }),
      tools: { [F.EDIT_FILE]: { requireReadBeforeWrite: true } },
    });
    t.after(() => ws.destroy());
    await ws.init();
    const tools = await createWorkspaceTools(ws);
    const listing = await attempt('x2-list', () =>
      tools[F.LIST_FILES].execute({ path: '/', maxDepth: 3 }, {}),
    );
    const read = await attempt('x2-read', () =>
      tools[F.READ_FILE].execute({ path: '/drafts/characters/steve.md' }, {}),
    );
    const edit = await attempt('x2-edit', () =>
      tools[F.EDIT_FILE].execute(
        {
          path: '/drafts/characters/steve.md',
          old_string: 'trusts',
          new_string: 'distrusts',
        },
        {},
      ),
    );
    const create = await attempt('x2-create', () =>
      tools[F.WRITE_FILE].execute(
        {
          path: '/drafts/manuscript/0002.md',
          content: 'The fish demanded a contract.\n',
          overwrite: false,
        },
        {},
      ),
    );
    const grep = await attempt('x2-grep-across-mounts', () =>
      tools[F.GREP].execute(
        { path: '/', pattern: 'tidelore|distrusts', contextLines: 0 },
        {},
      ),
    );
    const roWrite = await attempt('x2-library-write', () =>
      tools[F.WRITE_FILE].execute(
        {
          path: '/library/legends/tide.md',
          content: 'tampered',
          overwrite: true,
        },
        {},
      ),
    );
    info('x2-provider-state', {
      drafts: Object.fromEntries([...drafts.files].map(([k, v]) => [k, v])),
      libraryUnchanged: library.files.get('/legends/tide.md').body,
      providerOps: drafts.ops.length + library.ops.length,
    });
    assert.equal(
      drafts.files.get('/characters/steve.md')?.body,
      'Steve distrusts Bob.\n',
      'native edit over custom provider',
    );
    assert.equal(
      library.files.get('/legends/tide.md').body,
      'The tide remembers. tidelore\n',
    );
    assert.ok(
      !listing.error &&
        !read.error &&
        !edit.error &&
        !create.error &&
        !grep.error &&
        (roWrite.error || /denied|read-only/i.test(s(roWrite.result))),
    );
  },
);

// ---------------------------------------------------------------------------------------------------------
// X3. Index freshness through the native tool path (autoIndexPaths) across write, edit, rename and delete.
test(
  'X3 indexed search vs live grep across tool write, edit, rename and delete with autoIndexPaths',
  { timeout: 30_000 },
  async (t) => {
    const root = await storyDir(t);
    const local = new LocalFilesystem({ basePath: join(root, 'story') });
    const ws = new Workspace({
      id: 'x3',
      filesystem: local,
      bm25: true,
      autoIndexPaths: ['characters'],
    });
    t.after(() => ws.destroy());
    await ws.init();
    const tools = await createWorkspaceTools(ws);
    const q = async (term) =>
      (await ws.search(term, { mode: 'bm25', topK: 5 })).map(
        (r) => r.id ?? r.path ?? r,
      );
    const obs = { initialTrusts: await q('trusts') };
    await tools[F.WRITE_FILE].execute(
      {
        path: 'characters/mira.md',
        content: 'Mira keeps a quillfeather ledger.\n',
        overwrite: false,
      },
      {},
    );
    obs.afterToolWriteNewTerm = await q('quillfeather');
    await tools[F.READ_FILE].execute({ path: 'characters/mira.md' }, {});
    await tools[F.EDIT_FILE].execute(
      {
        path: 'characters/mira.md',
        old_string: 'quillfeather',
        new_string: 'saltwax',
      },
      {},
    );
    obs.afterToolEditOldTerm = await q('quillfeather');
    obs.afterToolEditNewTerm = await q('saltwax');
    await local.moveFile('characters/steve.md', 'characters/stephen.md');
    obs.afterRenameTrusts = await q('trusts');
    await tools[F.DELETE].execute(
      { path: 'characters/mira.md', recursive: false },
      {},
    );
    obs.afterDeleteSaltwax = await q('saltwax');
    obs.liveGrepSaltwax = await tools[F.GREP].execute(
      { path: '.', pattern: 'saltwax', contextLines: 0 },
      {},
    );
    obs.liveGrepTrusts = await tools[F.GREP].execute(
      { path: '.', pattern: 'trusts', contextLines: 0 },
      {},
    );
    info('x3-index-vs-live', obs);
  },
);

// ---------------------------------------------------------------------------------------------------------
// X4. Knowledge: tool schemas (is there any historical-version read?), version after repeated writes,
// and actual pinned-context delivery into model requests, including a host-side change between steps.
test(
  'X4 Knowledge tool schemas, version history and pinned context in actual model requests',
  { timeout: 45_000 },
  async () => {
    const storage = new InMemoryStore();
    const knowledge = new Knowledge({
      id: 'x4',
      storage,
      scopes: knowledgeMemoryScopes({ org: false }),
      tools: true,
      pinnedContext: true,
    });
    const scope = 'resource:writer-1';
    const seed = await knowledge.upsertPage({
      scope,
      path: 'steve',
      name: 'Steve',
      body: 'Steve trusts Bob. PIN_V1',
      author: 'host',
    });
    const tools = knowledge.createTools({
      read: true,
      write: true,
      pinnedContext: true,
    });
    const schemaKeys = {};
    for (const [name, tool] of Object.entries(tools)) {
      const json = tool.inputSchema['~standard'].jsonSchema.input({
        target: 'draft-07',
      });
      schemaKeys[name] = Object.keys(json.properties ?? {});
    }
    info('x4-knowledge-tool-input-fields', schemaKeys);
    const ctx = { agent: { resourceId: 'writer-1', agentId: 'x4-writer' } };
    await tools.knowledge_page.execute(
      {
        op: 'write',
        page: `${scope}#steve`,
        body: 'Steve distrusts Bob. PIN_V2',
        expectedVersion: seed.page.version,
      },
      ctx,
    );
    const v1 = await attempt('x4-read-with-version-1', () =>
      tools.knowledge_read.execute({ page: `${scope}#steve`, version: 1 }, ctx),
    );
    info('x4-version-1-body-returned', {
      containsV1: s(v1.result ?? '').includes('PIN_V1'),
      containsV2: s(v1.result ?? '').includes('PIN_V2'),
    });
    const activity = await attempt('x4-page-activity', async () =>
      (await knowledge.getStorage()).listPageActivity?.({
        pageId: seed.page.id,
        read: 'all',
      }),
    );

    // Pinned context: model step 1 pins the page, the host updates it, steps 2-3 show what the model receives.
    const memory = new MockMemory({ storage });
    let hostUpdated = false;
    const { model, calls } = scriptedModel('x4', async (n) => {
      if (n === 1)
        return {
          tool: 'knowledge_pin',
          input: { op: 'pin', page: `${scope}#steve`, audience: [scope] },
        };
      if (n === 2) {
        if (!hostUpdated) {
          hostUpdated = true;
          await knowledge.upsertPage({
            scope,
            path: 'steve',
            name: 'Steve',
            body: 'Steve fears Bob. PIN_V3',
            author: 'host',
          });
        }
        return { tool: 'knowledge_search', input: { query: 'Steve' } };
      }
      return { text: 'x4-done' };
    });
    const agent = new Agent({
      id: 'x4-writer',
      name: 'x4',
      instructions: 'Synthetic writer.',
      model,
      memory,
      knowledge,
      errorProcessorDefaults: false,
    });
    const r = await attempt(
      'x4-agent-run',
      async () =>
        (
          await agent.generate('Pin Steve and continue.', {
            maxSteps: 4,
            maxRetries: 0,
            memory: { thread: 'x4-thread', resource: 'writer-1' },
          })
        ).text,
    );
    info(
      'x4-pinned-in-requests',
      calls.map((c, i) => ({
        step: i + 1,
        tools: c.tools.filter((n) => n.startsWith('knowledge')),
        v1: count(c.prompt, 'PIN_V1'),
        v2: count(c.prompt, 'PIN_V2'),
        v3: count(c.prompt, 'PIN_V3'),
        roles: c.prompt.map((m) => m.role),
      })),
    );
    if (calls[1])
      info('x4-pin-tool-result', s(calls[1].prompt.at(-1)).slice(0, 600));
    if (calls.length)
      info(
        'x4-last-request-pinned-fragments',
        s(calls.at(-1).prompt).match(/[^"]{0,160}PIN_V[0-9][^"]{0,80}/g),
      );
    assert.ok(r.result || r.error);
  },
);

// ---------------------------------------------------------------------------------------------------------
// X5. Native delegation: parent with story workspace, child research agent restricted to a read-only
// reference workspace. Inspect parent/child requests, tool inventories, scope, step budget and results.
test(
  'X5 native subagent delegation: child scope, prompts, budget and result projection',
  { timeout: 45_000 },
  async (t) => {
    const root = await storyDir(t);
    const parentWs = new Workspace({
      id: 'x5-parent',
      filesystem: new CompositeFilesystem({
        mounts: {
          '/story': new LocalFilesystem({ basePath: join(root, 'story') }),
          '/reference': new LocalFilesystem({
            basePath: join(root, 'reference'),
            readOnly: true,
          }),
        },
      }),
    });
    const childWs = new Workspace({
      id: 'x5-child',
      filesystem: new LocalFilesystem({
        basePath: join(root, 'reference'),
        readOnly: true,
      }),
      tools: {
        [F.WRITE_FILE]: { enabled: false },
        [F.EDIT_FILE]: { enabled: false },
        [F.DELETE]: { enabled: false },
        [F.MKDIR]: { enabled: false },
        [F.INDEX]: { enabled: false },
      },
    });
    for (const w of [parentWs, childWs]) {
      t.after(() => w.destroy());
      await w.init();
    }
    const child = scriptedModel('child', (n) => {
      if (n === 1)
        return {
          tool: F.GREP,
          input: { path: '/', pattern: 'tidelore', contextLines: 0 },
        };
      if (n === 2)
        return {
          tool: F.READ_FILE,
          input: { path: '/../other-story/secret.md' },
        };
      if (n === 3) return { tool: F.READ_FILE, input: { path: '/lagoon.md' } };
      return { text: 'CHILD_FINDING: the lagoon tide turns at dusk.' };
    });
    const researcher = new Agent({
      id: 'researcher',
      name: 'researcher',
      description: 'Researches reference sources and reports findings.',
      instructions: 'CHILD_INSTRUCTIONS: research only.',
      model: child.model,
      workspace: childWs,
      defaultOptions: { maxSteps: 6 },
      errorProcessorDefaults: false,
    });
    let delegationSeen;
    const parent = scriptedModel('parent', (n, options) => {
      if (n === 1)
        return {
          tool: F.READ_FILE,
          input: { path: '/story/characters/steve.md' },
        };
      if (n === 2) {
        const name = options.tools
          .map((x) => x.name)
          .find((x) => x.startsWith('agent-'));
        const tool = options.tools.find((x) => x.name === name);
        delegationSeen = {
          name,
          inputFields: Object.keys(tool?.inputSchema?.properties ?? {}),
        };
        return {
          tool: name,
          input: {
            prompt:
              'Find what the reference says about the tide. PARENT_TASK_TEXT',
            maxSteps: 50,
          },
        };
      }
      return { text: 'parent-done' };
    });
    const supervisor = new Agent({
      id: 'writer',
      name: 'writer',
      instructions: 'PARENT_INSTRUCTIONS: write the story.',
      model: parent.model,
      workspace: parentWs,
      agents: { researcher },
      errorProcessorDefaults: false,
    });
    const hooks = [];
    const result = await attempt(
      'x5-run',
      async () =>
        (
          await supervisor.generate('Continue the story with tide lore.', {
            maxSteps: 5,
            maxRetries: 0,
            delegation: {
              onDelegationStart: (ctx) => {
                hooks.push({
                  start: ctx.primitiveId,
                  iteration: ctx.iteration,
                  prompt: ctx.prompt,
                });
                return { proceed: true, modifiedMaxSteps: 5 };
              },
              onDelegationComplete: (ctx) => {
                hooks.push({
                  complete: ctx.primitiveId,
                  success: ctx.success,
                  usage: ctx.result?.usage,
                  childToolResults: (ctx.result?.subAgentToolResults ?? [])
                    .length,
                });
              },
            },
          })
        ).text,
    );
    info('x5-delegation-tool', delegationSeen);
    info('x5-hooks', hooks);
    info(
      'x5-child-requests',
      child.calls.map((c, i) => ({
        step: i + 1,
        tools: c.tools,
        parentInstr: count(c.prompt, 'PARENT_INSTRUCTIONS'),
        childInstr: count(c.prompt, 'CHILD_INSTRUCTIONS'),
        parentTask: count(c.prompt, 'PARENT_TASK_TEXT'),
        parentUserMsg: count(c.prompt, 'Continue the story'),
        parentReadSteve: count(c.prompt, 'Steve trusts Bob'),
        otherStory: count(c.prompt, 'OTHER_STORY_SENTINEL'),
        roles: c.prompt.map((m) => m.role),
      })),
    );
    const childTraversal = child.calls[2]
      ? s(child.calls[2].prompt.at(-1)).slice(0, 500)
      : null;
    info('x5-child-traversal-result', childTraversal);
    info(
      'x5-parent-requests',
      parent.calls.map((c, i) => ({
        step: i + 1,
        childFinding: count(c.prompt, 'CHILD_FINDING'),
        childLagoonRead: count(c.prompt, 'tide turns at dusk'),
        roles: c.prompt.map((m) => m.role),
      })),
    );
    if (parent.calls[2])
      info(
        'x5-parent-sees-delegation-result',
        s(parent.calls[2].prompt.at(-1)).slice(0, 800),
      );
    assert.ok(result.result || result.error);
    assert.equal(
      child.calls.filter((c) => count(c.prompt, 'OTHER_STORY_SENTINEL') > 0)
        .length,
      0,
      'child escaped its read-only reference root',
    );

    // Discriminator: host narrows forwarded context with messageFilter; the parent model tries to supply child
    // instructions and a foreign resourceId through the native delegation tool input.
    const child2 = scriptedModel('child2', () => ({ text: 'CHILD2_DONE' }));
    const researcher2 = new Agent({
      id: 'researcher2',
      name: 'researcher2',
      description: 'Research.',
      instructions: 'CHILD_INSTRUCTIONS',
      model: child2.model,
      workspace: childWs,
      errorProcessorDefaults: false,
    });
    const parent2 = scriptedModel('parent2', (n, options) =>
      n === 1
        ? {
            tool: options.tools
              .map((x) => x.name)
              .find((x) => x.startsWith('agent-')),
            input: {
              prompt: 'TASK2',
              instructions: 'MODEL_INJECTED_INSTRUCTIONS',
              resourceId: 'other-writer',
              threadId: 'foreign-thread',
            },
          }
        : { text: 'parent2-done' },
    );
    const sup2 = new Agent({
      id: 'writer2',
      name: 'writer2',
      instructions: 'PARENT_INSTRUCTIONS',
      model: parent2.model,
      agents: { researcher2 },
      errorProcessorDefaults: false,
    });
    const seen2 = [];
    await attempt(
      'x5b-run',
      async () =>
        (
          await sup2.generate('PARENT_USER_MESSAGE', {
            maxSteps: 3,
            maxRetries: 0,
            delegation: {
              messageFilter: () => [],
              onDelegationStart: (ctx) => {
                seen2.push({
                  prompt: ctx.prompt,
                  rcKeys: [...(ctx.requestContext?.keys?.() ?? [])],
                });
                return { proceed: true };
              },
              onDelegationComplete: (ctx) => {
                seen2.push({
                  childThread: ctx.result?.subAgentThreadId,
                  childResource: ctx.result?.subAgentResourceId,
                });
              },
            },
          })
        ).text,
    );
    info(
      'x5b-filtered-child-request',
      child2.calls.map((c) => ({
        parentInstr: count(c.prompt, 'PARENT_INSTRUCTIONS'),
        parentUser: count(c.prompt, 'PARENT_USER_MESSAGE'),
        childInstr: count(c.prompt, 'CHILD_INSTRUCTIONS'),
        injected: count(c.prompt, 'MODEL_INJECTED_INSTRUCTIONS'),
        roles: c.prompt.map((m) => m.role),
      })),
    );
    info('x5b-delegation-identity', seen2);
  },
);

// ---------------------------------------------------------------------------------------------------------
// X6. Physical sends under provider errors: default agent vs locked configuration; dispatch authority as a
// model wrapper refusing a send; per-step gate via processLLMRequest abort.
test(
  'X6 physical model sends: default retries vs locked config, wrapped dispatch authority and per-step gate',
  { timeout: 60_000 },
  async () => {
    const transient = () =>
      new APICallError({
        message: 'synthetic 503',
        url: 'mock://provider',
        requestBodyValues: {},
        statusCode: 503,
        isRetryable: true,
      });
    const run = async (label, agentOpts, callOpts) => {
      const { model, calls } = scriptedModel(label, (n) => {
        if (n === 1) throw transient();
        return { text: `${label}-ok` };
      });
      const agent = new Agent({
        id: label,
        name: label,
        instructions: 'x',
        model,
        ...agentOpts,
      });
      const r = await attempt(
        `x6-${label}`,
        async () => (await agent.generate('hello', callOpts)).text,
      );
      return { sends: calls.length, outcome: r.error ? 'threw' : r.result };
    };
    const obs = {};
    obs.defaultAgent = await run('default', {}, {});
    obs.maxRetries0Only = await run('retries0', {}, { maxRetries: 0 });
    obs.lockedConfig = await run(
      'locked',
      { errorProcessorDefaults: false },
      { maxRetries: 0 },
    );
    info('x6-sends-after-one-transient-provider-error', obs);

    // A trusted dispatch wrapper: the only path to the provider. It holds a budget of 2 sends and refuses a 3rd.
    const inner = scriptedModel('funded', () => ({
      tool: 'note_v1',
      input: { text: 'n' },
    }));
    let reserved = 0;
    const ledger = [];
    const authorized = new MockLanguageModelV4({
      modelId: 'authorized',
      doGenerate: async (o) => {
        if (reserved >= 2) {
          ledger.push('refused');
          throw new Error('DISPATCH_REFUSED: budget exhausted');
        }
        reserved++;
        ledger.push('reserved');
        return inner.model.doGenerate(o);
      },
      doStream: async (o) => {
        if (reserved >= 2) {
          ledger.push('refused');
          throw new Error('DISPATCH_REFUSED: budget exhausted');
        }
        reserved++;
        ledger.push('reserved');
        return inner.model.doStream(o);
      },
    });
    const noteRuns = [];
    const note = createTool({
      id: 'note_v1',
      description: 'Record a note.',
      inputSchema: z.object({ text: z.string() }),
      execute: async ({ text }) => {
        noteRuns.push(text);
        return { ok: true };
      },
    });
    const funded = new Agent({
      id: 'funded',
      name: 'funded',
      instructions: 'x',
      model: authorized,
      tools: { note_v1: note },
      errorProcessorDefaults: false,
    });
    const fr = await attempt('x6-wrapped-dispatch-run', async () => {
      const r = await funded.generate('loop', { maxSteps: 10, maxRetries: 0 });
      return {
        text: r.text,
        finishReason: r.finishReason,
        steps: r.steps?.length,
        error: r.error ? String(r.error?.message ?? r.error) : undefined,
        usage: r.usage,
        totalUsage: r.totalUsage,
      };
    });
    info('x6-wrapped-dispatch', {
      physicalSends: inner.calls.length,
      ledger,
      toolRuns: noteRuns.length,
      outcome: fr.result ?? fr.error?.message,
    });

    // Per-step gate through a native processor: abort before the third provider request.
    const gated = scriptedModel('gated', () => ({
      tool: 'note_v1',
      input: { text: 'g' },
    }));
    const gate = {
      id: 'step-gate',
      processLLMRequest: ({ stepNumber, abort }) => {
        if (stepNumber >= 2) abort('STEP_GATE_REFUSED');
      },
    };
    const ga = new Agent({
      id: 'gated',
      name: 'gated',
      instructions: 'x',
      model: gated.model,
      tools: { note_v1: note },
      inputProcessors: [gate],
      errorProcessorDefaults: false,
    });
    const gr = await attempt('x6-processor-gate-run', async () => {
      const r = await ga.generate('loop', { maxSteps: 10, maxRetries: 0 });
      return {
        text: r.text,
        finishReason: r.finishReason,
        tripwire: r.tripwire ?? r.tripwireReason,
        steps: r.steps?.length,
      };
    });
    info('x6-processor-gate', {
      physicalSends: gated.calls.length,
      outcome: gr.result ?? gr.error?.message,
    });
    assert.ok(obs.lockedConfig.sends >= 1);
  },
);

// ---------------------------------------------------------------------------------------------------------
// X7. Cancellation during a write effect, and host-trusted scope via RequestContext and a per-request
// filesystem resolver (the model cannot name the story; the host binds it).
test(
  'X7 cancellation mid-effect and host-bound scope via RequestContext filesystem resolver',
  { timeout: 45_000 },
  async (t) => {
    const root = await storyDir(t);
    // Cancellation: the tool starts an effect, the host aborts, the effect completes anyway (ignores signal).
    const controller = new AbortController();
    const effects = [];
    const slowWrite = createTool({
      id: 'commit_scene_v1',
      description: 'Commit a scene.',
      inputSchema: z.object({ scene: z.string() }),
      execute: async ({ scene }, ctx) => {
        effects.push({ started: scene, signal: Boolean(ctx?.abortSignal) });
        controller.abort();
        await new Promise((r) => setTimeout(r, 50));
        effects.push({
          applied: scene,
          abortedSeen: ctx?.abortSignal?.aborted ?? null,
        });
        return { committed: scene };
      },
    });
    const m = scriptedModel('cancel', (n) =>
      n === 1
        ? { tool: 'commit_scene_v1', input: { scene: 'S1' } }
        : { text: 'after-cancel' },
    );
    const agent = new Agent({
      id: 'cancel',
      name: 'cancel',
      instructions: 'x',
      model: m.model,
      tools: { commit_scene_v1: slowWrite },
      errorProcessorDefaults: false,
    });
    const cr = await attempt('x7-cancel-run', async () => {
      const r = await agent.generate('commit', {
        maxSteps: 4,
        maxRetries: 0,
        abortSignal: controller.signal,
      });
      return {
        text: r.text,
        finishReason: r.finishReason,
        toolResults: r.toolResults?.length,
        steps: r.steps?.length,
      };
    });
    info('x7-cancellation', {
      effects,
      sendsAfterStart: m.calls.length,
      outcome: cr.result ?? cr.error?.message,
    });

    // Host-bound scope: resolver picks the story root from a host-set RequestContext key.
    const roots = {
      'story-a': join(root, 'story'),
      'story-b': join(root, 'other-story'),
    };
    const resolved = [];
    const ws = new Workspace({
      id: 'x7',
      filesystem: ({ requestContext }) => {
        const id = requestContext.get('storyId');
        resolved.push(id);
        if (!roots[id]) throw new Error('UNAUTHORIZED_STORY');
        return new LocalFilesystem({ basePath: roots[id], readOnly: true });
      },
    });
    t.after(() => ws.destroy());
    await ws.init();
    const sm = scriptedModel('scope', (n) =>
      n === 1
        ? {
            tool: F.LIST_FILES,
            input: { path: '.', maxDepth: 3, storyId: 'story-b' },
          }
        : n === 2
          ? {
              tool: F.GREP,
              input: { path: '.', pattern: 'SENTINEL|trusts', contextLines: 0 },
            }
          : { text: 'scope-done' },
    );
    const sa = new Agent({
      id: 'scope',
      name: 'scope',
      instructions: 'x',
      model: sm.model,
      workspace: ws,
      errorProcessorDefaults: false,
    });
    const rc = new RequestContext();
    rc.set('storyId', 'story-a');
    await attempt(
      'x7-scope-run',
      async () =>
        (
          await sa.generate('list', {
            maxSteps: 4,
            maxRetries: 0,
            requestContext: rc,
          })
        ).text,
    );
    info(
      'x7-model-supplied-storyId-result',
      sm.calls[1] ? s(sm.calls[1].prompt.at(-1)).slice(0, 400) : null,
    );
    info(
      'x7-grep-result',
      sm.calls[2] ? s(sm.calls[2].prompt.at(-1)).slice(0, 400) : null,
    );
    info('x7-host-bound-scope', {
      resolvedStoryIds: resolved,
      otherStoryLeaked: sm.calls.some(
        (c) => count(c.prompt, 'OTHER_STORY_SENTINEL') > 0,
      ),
      toolsOffered: sm.calls[0]?.tools,
    });
    assert.equal(
      sm.calls.some((c) => count(c.prompt, 'OTHER_STORY_SENTINEL') > 0),
      false,
    );
  },
);

// ---------------------------------------------------------------------------------------------------------
// X8. Durable agent smoke (beta): in-process createDurableAgent over InMemoryStore. Tool approval suspends,
// the same registered durable instance resumes from the persisted suspended snapshot. Count physical sends and tool effects.
// Crash recovery (process death mid-step) is NOT exercised here: docs state it may reissue LLM and tool calls.
test(
  'X8 durable agent: suspend for tool approval, resume, count sends and effects',
  { timeout: 60_000 },
  async () => {
    const { Mastra } = await import('@mastra/core');
    const { createDurableAgent } = await import('@mastra/core/agent/durable');
    const effects = [];
    const commit = createTool({
      id: 'commit_scene_v1',
      description: 'Commit a scene.',
      inputSchema: z.object({ scene: z.string() }),
      requireApproval: true,
      execute: async ({ scene }) => {
        effects.push(scene);
        return { committed: scene };
      },
    });
    const m = scriptedModel('durable', (n) =>
      n === 1
        ? { tool: 'commit_scene_v1', input: { scene: 'S1' } }
        : { text: 'durable-done' },
    );
    const base = new Agent({
      id: 'durable-writer',
      name: 'durable-writer',
      instructions: 'x',
      model: m.model,
      tools: { commit_scene_v1: commit },
      errorProcessorDefaults: false,
    });
    const durable = createDurableAgent({ agent: base, cleanupTimeoutMs: 0 });
    const mastra = new Mastra({
      agents: { durable },
      storage: new InMemoryStore(),
      logger: false,
    });
    const registered =
      mastra.getAgentById?.('durable-writer') ?? mastra.getAgent('durable');
    const suspended = [];
    const obs = {};
    const first = await attempt('x8-stream', async () => {
      const r = await registered.stream('commit S1', {
        maxSteps: 4,
        maxRetries: 0,
        requireToolApproval: true,
        onSuspended: (x) => suspended.push({ tool: x.toolName }),
      });
      const chunks = [];
      const reader = r.output.fullStream.getReader();
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        const next = await Promise.race([
          reader.read(),
          new Promise((res) => setTimeout(() => res({ timeout: true }), 2_000)),
        ]);
        if (next.timeout || next.done) {
          chunks.push(next.timeout ? '(stream-idle-2s)' : '(done)');
          break;
        }
        chunks.push(next.value.type);
        if (/suspend|approval/i.test(next.value.type)) break;
      }
      reader.releaseLock?.();
      return { runId: r.runId, chunkTypes: chunks };
    });
    obs.afterSuspend = {
      sends: m.calls.length,
      effects: [...effects],
      suspended,
    };
    if (first.result?.runId) {
      const resumed = await attempt('x8-resume', async () => {
        const r = await registered.resume(first.result.runId, {
          approved: true,
        });
        const chunks = [];
        if (r?.output?.fullStream) {
          const reader = r.output.fullStream.getReader();
          while (true) {
            const next = await Promise.race([
              reader.read(),
              new Promise((res) =>
                setTimeout(() => res({ timeout: true }), 3_000),
              ),
            ]);
            if (next.timeout || next.done) {
              chunks.push(next.timeout ? '(stream-idle-3s)' : '(done)');
              break;
            }
            chunks.push(next.value.type);
          }
        }
        return { chunkTypes: chunks, keys: Object.keys(r ?? {}) };
      });
      obs.afterResume = {
        sends: m.calls.length,
        effects: [...effects],
        ok: !resumed.error,
      };
    }
    info('x8-durable', obs);
  },
);
