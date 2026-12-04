import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createSkillArtifactSource, prepareSkillBundle } from '../../dist/skills/bundle.js';
import { parseSkillMarkdown } from '../../dist/skills/parse.js';
import { createDirectorySkillSource, readSkillDirectory } from '../../dist/skills/source.js';
import { skillTools } from '../../dist/skills/activation.js';

const enc = (s) => new TextEncoder().encode(s);
const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/skills');
const ctx = () => ({ effectKey: 'e', signal: new AbortController().signal });
const doc = (header, body = '# Body\n') => enc(`---\n${header}\n---\n${body}`);
const base = 'name: demo\ndescription: A demo skill.';
const parse = (header, name = 'demo') => parseSkillMarkdown(name, doc(header));
const refused = (result, code) => {
  assert.equal(result.ok, false, `expected refusal ${code}`);
  assert.equal(result.code, code);
};
const bundleOf = (skillMd, extra = []) => prepareSkillBundle('demo', [{ path: 'SKILL.md', bytes: skillMd }, ...extra]);
const goodMd = doc(base);

// ---------- T01 parser and digest ----------

test('parser accepts the strict profile, CRLF framing and quoted string versions', () => {
  const result = parse(`${base}\nlicense: MIT\ncompatibility: any\nallowed-tools: a b\nmetadata:\n  version: "1.1"`);
  assert.equal(result.ok, true);
  assert.equal(result.body, '# Body\n');
  assert.equal(result.frontmatter.metadata.version, '1.1');
  assert.equal(result.frontmatter.allowedTools, 'a b');
  assert.equal(Object.getPrototypeOf(result.frontmatter.metadata), null);
  assert.equal(parseSkillMarkdown('demo', enc('---\r\nname: demo\r\ndescription: d\r\n---\r\nbody')).ok, true);
});

test('parser refuses byte-level and boundary violations', () => {
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...goodMd]);
  refused(parseSkillMarkdown('demo', withBom), 'bom');
  refused(parseSkillMarkdown('demo', new Uint8Array([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0x0a, 0x2d, 0x2d, 0x2d, 0x0a, 0x78])), 'invalid-utf8');
  refused(parseSkillMarkdown('demo', doc(base, 'body\u0000')), 'nul');
  refused(parse(`${base}\rlicense: x`), 'bare-cr');
  refused(parseSkillMarkdown('demo', enc('name: demo\n')), 'frontmatter-missing');
  refused(parseSkillMarkdown('demo', enc('---\nname: demo\ndescription: d\n')), 'frontmatter-missing');
  refused(parseSkillMarkdown('demo', doc(base, '  \n')), 'empty-body');
});

test('parser refuses YAML constructs outside the profile without calling toJS', () => {
  refused(parse(`%YAML 1.2\n${base}`), 'directive');
  refused(parse(`${base}\n...`), 'directive');
  refused(parse(`${base}\nlicense: &a x`), 'anchor-or-tag');
  refused(parse(`${base}\nlicense: !!str x`), 'anchor-or-tag');
  refused(parse(`${base}\nlicense: !custom x`), 'anchor-or-tag');
  refused(parse(`${base}\nlicense: *a`), 'alias-or-collection');
  refused(parse(`${base}\n<<: x`), 'unsafe-key');
  refused(parse(`${base}\n__proto__: x`), 'unsafe-key');
  refused(parse(`${base}\nmetadata:\n  __proto__: x`), 'unsafe-key');
  refused(parse(`${base}\nmetadata:\n  constructor: x`), 'unsafe-key');
  refused(parse(`${base}\nname: demo`), 'duplicate-key');
  refused(parse(`${base}\nmetadata:\n  a: x\n  a: y`), 'duplicate-key');
  refused(parse(`${base}\nextra: x`), 'unknown-field');
  refused(parse(`${base}\nmetadata:\n  n: 1`), 'non-string');
  refused(parse(`${base}\nmetadata:\n  n: [a]`), 'alias-or-collection');
  refused(parse(`${base}\nmetadata:\n  n:\n    deep: x`), 'alias-or-collection');
  refused(parse(`${base}\nmetadata: text`), 'non-string');
  refused(parse(`${base}\nlicense: 5`), 'non-string');
  refused(parse(`${base}\nlicense: ~`), 'non-string');
  refused(parse(`${base}\n? [a]\n: b`), 'alias-or-collection');
  refused(parse('- a\n- b'), 'not-a-map');
  refused(parse('just text'), 'not-a-map');
  refused(parse('name: [unclosed'), 'yaml-invalid');
});

test('parser refuses escaped lone surrogates, controls, blanks and name problems', () => {
  refused(parse(`name: demo\ndescription: "a\\ud800b"`), 'invalid-field');
  refused(parse(`name: demo\ndescription: "a\\u0007b"`), 'invalid-field');
  refused(parse('name: demo\ndescription: "  "'), 'invalid-field');
  refused(parse('name: demo'), 'invalid-field');
  refused(parse(`${base}\nlicense: ""`), 'invalid-field');
  refused(parse('name: Demo\ndescription: d', 'Demo'), 'invalid-field');
  refused(parse('name: a--b\ndescription: d', 'a--b'), 'invalid-field');
  refused(parse('name: other\ndescription: d'), 'name-mismatch');
  assert.equal(parse('name: demo\ndescription: "pair \\ud83d\\ude00 ok"').ok, true);
});

test('parser ceilings: exact size passes, one byte over refuses', () => {
  const pad = (n) => 'x'.repeat(n);
  // SKILL.md 64 KiB
  const head = enc(`---\n${base}\n---\n`);
  const exact = new Uint8Array(64 * 1024).fill(0x61);
  exact.set(head);
  assert.equal(parseSkillMarkdown('demo', exact).ok, true);
  refused(parseSkillMarkdown('demo', new Uint8Array(64 * 1024 + 1).fill(0x61)), 'too-large');
  // frontmatter 8 KiB: header bytes counted before the closing line
  const headerOf = (bytes) => {
    const entries = [];
    let used = enc(`${base}\nmetadata:\n`).length;
    for (let i = 0; used < bytes; i += 1) {
      const room = bytes - used;
      const line = `  k${String(i).padStart(2, '0')}: "`;
      const valueLen = Math.min(250, Math.max(0, room - enc(line).length - 2));
      const entry = `${line}${pad(valueLen)}"\n`;
      entries.push(entry);
      used += enc(entry).length;
      if (valueLen === 0) break;
    }
    return `${base}\nmetadata:\n${entries.join('')}`.replace(/\n$/, '');
  };
  const h8k = headerOf(8 * 1024 + 1); // header text + its LF = 8193 bytes before closing line
  const sizeOf = (h) => enc(`${h}\n`).length;
  const ok = h8k.replace(/x"$/, '"'); // trim one byte
  assert.equal(sizeOf(ok), 8 * 1024);
  assert.equal(parse(ok).ok, true);
  refused(parse(h8k), 'frontmatter-too-large');
  // root pairs and metadata count and code points
  refused(parse(`${base}\nlicense: a\ncompatibility: b\nallowed-tools: c\nmetadata:\n  a: b\nextra: x`), 'too-many-fields');
  const meta = (n) => Array.from({ length: n }, (_, i) => `  k${i}: v`).join('\n');
  assert.equal(parse(`${base}\nmetadata:\n${meta(32)}`).ok, true);
  refused(parse(`${base}\nmetadata:\n${meta(33)}`), 'too-many-fields');
  assert.equal(parse(`${base}\nmetadata:\n  k: "${'é'.repeat(256)}"`).ok, true);
  refused(parse(`${base}\nmetadata:\n  k: "${'é'.repeat(257)}"`), 'invalid-field');
  assert.equal(parse(`name: demo\ndescription: "${'d'.repeat(1024)}"`).ok, true);
  refused(parse(`name: demo\ndescription: "${'d'.repeat(1025)}"`), 'invalid-field');
  assert.equal(parse(`${base}\nlicense: "${'l'.repeat(500)}"`).ok, true);
  refused(parse(`${base}\nlicense: "${'l'.repeat(501)}"`), 'invalid-field');
  refused(parse(`${base}\ncompatibility: "${'l'.repeat(501)}"`), 'invalid-field');
});

test('bundle path, extension, segment, count and size refusals (one over each ceiling)', () => {
  const file = (p, n = 1) => ({ path: p, bytes: new Uint8Array(n).fill(0x61) });
  const code = (extra) => bundleOf(goodMd, extra).code;
  assert.equal(bundleOf(goodMd, [file('references/a.md')]).ok, true);
  for (const bad of ['scripts/run.md', 'references/a.sh', 'references/a', 'references/.hidden.md', 'references/../a.md', 'references/A.md',
    'references/a b.md', 'references/a\\b.md', 'references/a:b.md', 'references/a%b.md', '/references/a.md', 'references/con.md',
    'references/nul.txt', 'references/a./b.md', 'references//a.md', 'references/é.md', 'a.md', 'SKILL.MD', 'references/a.md/']) {
    assert.equal(bundleOf(goodMd, [file(bad)]).ok, false, bad);
  }
  assert.equal(code([file('references/a.sh')]), 'unsupported-extension');
  assert.equal(code([file('references/a.md'), file('references/a.md')]), 'duplicate-path');
  assert.equal(code([file('references/a.md'), file('references/a.md/b.md')]), 'path-conflict');
  assert.equal(code([file('references/a.txt', 1), file('references/a.txt/x.md', 1)]), 'path-conflict');
  assert.equal(bundleOf(goodMd, [file('references/a/b/c.md')]).ok, true); // 4 segments
  assert.equal(code([file('references/a/b/c/d.md')]), 'invalid-path'); // 5 segments
  const longOk = `references/${'a'.repeat(256 - 'references/'.length - 3)}.md`;
  assert.equal(longOk.length, 256);
  assert.equal(bundleOf(goodMd, [file(longOk)]).ok, true);
  assert.equal(code([file(`${longOk.slice(0, -3)}x.md`)]), 'invalid-path');
  assert.equal(code([file('references/a.md', 32 * 1024 + 1)]), 'file-too-large');
  assert.equal(bundleOf(goodMd, [file('references/a.md', 32 * 1024)]).ok, true);
  // 32 entries including SKILL.md pass, 33 refuse
  const many = (n) => Array.from({ length: n }, (_, i) => file(`references/f${i}.md`));
  assert.equal(bundleOf(goodMd, many(31)).ok, true);
  assert.equal(code(many(32)), 'too-many-files');
  // raw bundle bytes 256 KiB: SKILL.md pad + 32 KiB resources
  const bigBody = new Uint8Array(64 * 1024).fill(0x61);
  bigBody.set(enc(`---\n${base}\n---\n`));
  const resources = Array.from({ length: 6 }, (_, i) => file(`references/r${i}.md`, 32 * 1024));
  assert.equal(bundleOf(bigBody, resources).ok, true); // 64 + 192 = 256 KiB
  assert.equal(bundleOf(bigBody, [...resources, file('references/z.md', 1)]).code, 'bundle-too-large');
  assert.equal(bundleOf(goodMd, []).ok, true);
  assert.equal(prepareSkillBundle('demo', [file('references/a.md')]).code, 'missing-skill-md');
  assert.equal(prepareSkillBundle('Bad_Name', [{ path: 'SKILL.md', bytes: goodMd }]).code, 'invalid-name');
  assert.equal(bundleOf(goodMd, [{ path: 'references/a.md', bytes: new Uint8Array([0xff]) }]).code, 'invalid-resource-text');
  assert.equal(bundleOf(goodMd, [{ path: 'references/a.md', bytes: new Uint8Array([0x61, 0]) }]).code, 'invalid-resource-text');
});

test('digest is order-independent, byte-sensitive, name-bound and caller-mutation-proof', () => {
  const files = [
    { path: 'SKILL.md', bytes: goodMd },
    { path: 'references/a.md', bytes: enc('alpha') },
    { path: 'assets/b.txt', bytes: enc('beta') },
  ];
  const first = prepareSkillBundle('demo', files);
  const second = prepareSkillBundle('demo', [...files].reverse());
  assert.match(first.bundle.ref.digest, /^[0-9a-f]{64}$/);
  assert.equal(first.bundle.ref.digest, second.bundle.ref.digest);
  const changed = prepareSkillBundle('demo', [files[0], { path: 'references/a.md', bytes: enc('alphb') }, files[2]]);
  assert.notEqual(changed.bundle.ref.digest, first.bundle.ref.digest);
  const renamed = prepareSkillBundle('demo', [files[0], { path: 'references/c.md', bytes: enc('alpha') }, files[2]]);
  assert.notEqual(renamed.bundle.ref.digest, first.bundle.ref.digest);
  // mutating the caller's buffer after preparation changes nothing in the artifact
  const live = Uint8Array.from(enc('alpha'));
  const prepared = prepareSkillBundle('demo', [files[0], { path: 'references/a.md', bytes: live }]);
  live.fill(0x7a);
  assert.equal(prepared.bundle.resource('references/a.md'), 'alpha');
  assert.equal(prepared.bundle.resource('SKILL.md'), undefined);
  assert.equal(prepared.bundle.resource('__proto__'), undefined);
});

// ---------- T02 directory source and fixtures ----------

async function fixtureFiles(name) {
  const walk = async (rel) => {
    const { readdir } = await import('node:fs/promises');
    const out = [];
    for (const entry of await readdir(path.join(fixtures, name, rel), { withFileTypes: true })) {
      const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) out.push(...(await walk(child)));
      else out.push({ path: child, bytes: new Uint8Array(await readFile(path.join(fixtures, name, child))) });
    }
    return out;
  };
  return walk('');
}

test('in-memory and directory digests agree for both specimens; catalog and resources match', async () => {
  const result = await createDirectorySkillSource(['evidence-review', 'scoped-revision'].map((n) => path.join(fixtures, n)));
  assert.equal(result.ok, true);
  for (const name of ['evidence-review', 'scoped-revision']) {
    const memory = prepareSkillBundle(name, await fixtureFiles(name));
    assert.equal(memory.ok, true, name);
    const fromDirectory = result.source.list().find((b) => b.ref.name === name);
    assert.equal(fromDirectory.ref.digest, memory.bundle.ref.digest);
    assert.equal(result.source.resolve(memory.bundle.ref), fromDirectory);
    assert.equal(result.source.resolve({ name, digest: '0'.repeat(64) }), undefined);
  }
  const scoped = result.source.list()[1];
  assert.equal(scoped.frontmatter.allowedTools, 'read_editable_v1 replace_label_v1');
  assert.match(scoped.resource('assets/revision-template.md'), /Revision template/);
  assert.equal(createSkillArtifactSource([scoped, scoped]).code, 'duplicate-name');
});

test('directory source refuses symlinks, hard links, special files, unknown files, bad roots and excess before reading', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'skills-'));
  try {
    const make = async (name, extra) => {
      const dir = path.join(root, name);
      await mkdir(path.join(dir, 'references'), { recursive: true });
      await writeFile(path.join(dir, 'SKILL.md'), goodMd);
      await extra?.(dir);
      return dir;
    };
    const good = await make('demo');
    assert.equal((await createDirectorySkillSource([good])).ok, true);
    const sym = await make('sym', (d) => symlink(path.join(good, 'SKILL.md'), path.join(d, 'references/a.md')));
    assert.equal((await readSkillDirectory(sym)).code, 'symlink');
    const linkedRoot = path.join(root, 'linkroot');
    await symlink(good, linkedRoot);
    assert.equal((await readSkillDirectory(linkedRoot)).code, 'symlink');
    const hard = await make('hard', async (d) => {
      await writeFile(path.join(root, 'outside.md'), 'x');
      await link(path.join(root, 'outside.md'), path.join(d, 'references/a.md'));
    });
    assert.equal((await readSkillDirectory(hard)).code, 'hard-link');
    const { execFileSync } = await import('node:child_process');
    const fifo = await make('fifo', (d) => execFileSync('mkfifo', [path.join(d, 'references/a.md')]));
    assert.equal((await readSkillDirectory(fifo)).code, 'special-file');
    const script = await make('script', (d) => writeFile(path.join(d, 'run.sh'), '#!/bin/sh'));
    assert.equal((await createDirectorySkillSource([script])).code, 'invalid-path');
    const bigFile = await make('bigfile', (d) => writeFile(path.join(d, 'references/a.md'), Buffer.alloc(64 * 1024 + 1)));
    assert.equal((await readSkillDirectory(bigFile)).code, 'too-large');
    const flood = await make('flood', async (d) => {
      for (let i = 0; i < 70; i += 1) await mkdir(path.join(d, `references/d${i}`));
    });
    assert.equal((await readSkillDirectory(flood)).code, 'too-many-entries');
    assert.equal((await readSkillDirectory(path.join(good, 'SKILL.md'))).code, 'not-a-directory');
    assert.equal((await readSkillDirectory(path.join(root, 'missing'))).code, 'unreadable');
    // after preparation, mutating the source does not change the artifact; a new preparation differs
    const live = await createDirectorySkillSource([good]);
    const before = live.source.list()[0].ref.digest;
    await writeFile(path.join(good, 'SKILL.md'), doc(base, '# Changed\n'));
    assert.equal(live.source.list()[0].instructions, '# Body\n');
    assert.notEqual((await createDirectorySkillSource([good])).source.list()[0].ref.digest, before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// ---------- T03 skill tools ----------

async function tools(options = {}) {
  const dirs = ['evidence-review', 'scoped-revision'].map((n) => path.join(fixtures, n));
  const { source } = await createDirectorySkillSource(dirs);
  const eligible = source.list().map((b) => b.ref);
  const st = skillTools({ source, eligible, ...options });
  const [load, read] = st.bindings;
  return { st, source, eligible, load, read, call: (b, input) => b.invoke(input, ctx()) };
}

test('tool names come from the single SKILL_CONTROL_TOOLS definition; definitions are schema-only', async () => {
  const { SKILL_CONTROL_TOOLS } = await import('../../dist/turn/control-tools.js');
  const { st } = await tools();
  assert.deepEqual(st.bindings.map((b) => b.name), [...SKILL_CONTROL_TOOLS]);
  for (const b of st.bindings) assert.equal('execute' in b.definition, false);
  assert.deepEqual(st.summaries().map((s) => s.name), ['evidence-review', 'scoped-revision']);
  assert.deepEqual(Object.keys(st.summaries()[0]), ['name', 'description']);
});

test('load returns the full body once, pending is not active, repeat is a no-op acknowledgement', async () => {
  const { st, load, read, call, source } = await tools();
  const first = await call(load, { name: 'evidence-review' });
  assert.equal(first.outcome.kind, 'ok');
  assert.equal(first.outcome.output.kind, 'loaded');
  assert.equal(first.outcome.output.text, source.list()[0].instructions);
  // pending: not active, so a read and a second load are both refused and never "already loaded"
  assert.equal((await call(read, { name: 'evidence-review', path: 'references/rubric.md' })).outcome.code, 'not-available');
  assert.equal((await call(load, { name: 'evidence-review' })).outcome.code, 'load-pending');
  assert.deepEqual(st.activeRefs(), []);
  assert.equal(st.commit('evidence-review'), true);
  const again = await call(load, { name: 'evidence-review' });
  assert.deepEqual(again.outcome, { kind: 'ok', output: { kind: 'already_loaded', ref: source.list()[0].ref } });
  assert.equal('text' in again.outcome.output, false);
  assert.equal(st.commit('evidence-review'), false);
});

test('release frees a pending slot; more than two active refs is refused', async () => {
  const { st, call, load, eligible, source } = await tools();
  assert.equal((await call(load, { name: 'scoped-revision' })).outcome.kind, 'ok');
  st.release('scoped-revision');
  assert.equal((await call(load, { name: 'scoped-revision' })).outcome.kind, 'ok'); // slot was released
  assert.equal(st.commit('scoped-revision'), true);
  // three-skill source: the third load exceeds the two-active cap
  const third = prepareSkillBundle('third', [{ path: 'SKILL.md', bytes: doc('name: third\ndescription: t') }]).bundle;
  const all = createSkillArtifactSource([...source.list(), third]).source;
  const refs = [...eligible, third.ref];
  const capped = skillTools({ source: all, eligible: refs });
  const [l] = capped.bindings;
  assert.equal((await call(l, { name: 'evidence-review' })).outcome.kind, 'ok');
  capped.commit('evidence-review');
  assert.equal((await call(l, { name: 'scoped-revision' })).outcome.kind, 'ok'); // pending counts
  const over = await call(l, { name: 'third' });
  assert.deepEqual(over.outcome, { kind: 'recoverable', code: 'skill-limit' });
  assert.deepEqual(capped.activeRefs().map((r) => r.name), ['evidence-review']);
});

test('read serves only included resources of active refs; everything else is the same not-available', async () => {
  const { st, call, load, read, source } = await tools();
  await call(load, { name: 'evidence-review' });
  st.commit('evidence-review');
  const fresh = async () => {
    const t = await tools();
    await t.call(t.load, { name: 'evidence-review' });
    t.st.commit('evidence-review');
    return t;
  };
  const ok = await call(read, { name: 'evidence-review', path: 'references/rubric.md' });
  assert.equal(ok.outcome.kind, 'ok');
  assert.equal(ok.outcome.output.text, source.list()[0].resource('references/rubric.md'));
  assert.deepEqual(ok.outcome.output.ref, source.list()[0].ref);
  const na = { kind: 'recoverable', code: 'not-available' };
  for (const input of [
    { name: 'scoped-revision', path: 'assets/revision-template.md' }, // eligible but not active
    { name: 'nope', path: 'references/rubric.md' },
    { name: 'evidence-review', path: 'SKILL.md' },
    { name: 'evidence-review', path: '../scoped-revision/SKILL.md' },
    { name: 'evidence-review', path: '/etc/passwd' },
    { name: 'evidence-review', path: 'references/missing.md' },
    { name: 'evidence-review', path: 'https://example.com/x' },
    { name: '__proto__', path: 'x' },
  ]) {
    const t = await fresh(); // each denial attempt consumes read budget, so use a fresh turn
    assert.deepEqual((await t.call(t.read, input)).outcome, na, JSON.stringify(input));
  }
  assert.equal((await call(read, { name: 'evidence-review', path: 'x', extra: 1 })).outcome.code, 'invalid-input');
});

test('resource reads are capped at four and oversize results are refused, not truncated', async () => {
  const { st, call, load, read } = await tools();
  await call(load, { name: 'evidence-review' });
  st.commit('evidence-review');
  const input = { name: 'evidence-review', path: 'references/rubric.md' };
  for (let i = 0; i < 4; i += 1) assert.equal((await call(read, input)).outcome.kind, 'ok');
  assert.deepEqual((await call(read, input)).outcome, { kind: 'recoverable', code: 'resource-limit' });
  const small = await tools({ maxResultBytes: 200 });
  assert.deepEqual((await small.call(small.load, { name: 'evidence-review' })).outcome, { kind: 'recoverable', code: 'too-large' });
  assert.deepEqual(small.st.activeRefs(), []); // nothing was reserved by the refused load
  assert.equal((await small.call(small.load, { name: 'scoped-revision' })).outcome.code, 'too-large');
});

test('preflight refuses load with any other proposal (dependent read) before either operation', async () => {
  const { st, call, load } = await tools();
  const L = { toolName: 'load_skill_v1' };
  const R = { toolName: 'read_skill_resource_v1' };
  assert.deepEqual(st.preflight([L]), { ok: true });
  assert.deepEqual(st.preflight([R]), { ok: true });
  assert.deepEqual(st.preflight([L, R]), { ok: false, code: 'load-not-singleton' });
  assert.deepEqual(st.preflight([R, L]), { ok: false, code: 'load-not-singleton' });
  assert.deepEqual(st.preflight([L, { toolName: 'read_record_v1' }]), { ok: false, code: 'load-not-singleton' });
  assert.deepEqual(st.preflight([L, L]), { ok: false, code: 'load-not-singleton' });
  assert.deepEqual(st.preflight([R, { toolName: 'read_record_v1' }]), { ok: true }); // independent reads may share a batch
  assert.deepEqual(st.preflight([R, R, R, R, R]), { ok: false, code: 'resource-limit' });
  // preflight changed nothing: a load still works and is not pending-blocked
  assert.equal((await call(load, { name: 'evidence-review' })).outcome.kind, 'ok');
});

test('inert allowed-tools never changes tool exposure; construction refuses bad eligibility', async () => {
  const { st, call, load, source, eligible } = await tools();
  assert.equal(source.list()[1].frontmatter.allowedTools.includes('replace_label_v1'), true);
  const before = st.bindings.map((b) => b.name);
  await call(load, { name: 'scoped-revision' });
  st.commit('scoped-revision');
  assert.deepEqual(st.bindings.map((b) => b.name), before); // exposed tools are the two fixed controls, unchanged
  assert.equal(before.includes('replace_label_v1'), false);
  assert.throws(() => skillTools({ source, eligible: [{ name: 'evidence-review', digest: '0'.repeat(64) }] }), /unavailable/);
  assert.throws(() => skillTools({ source, eligible: [eligible[0], eligible[0]] }), /duplicate/);
  assert.deepEqual((await call(load, { name: 'unlisted' })).outcome, { kind: 'recoverable', code: 'not-available' });
});
