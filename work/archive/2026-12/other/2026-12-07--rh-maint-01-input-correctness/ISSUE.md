# RH-MAINT-01 | Collection query and Storyteller publication input correctness

**State: Done (2026-12-07).** Publisher correction integrated into `implementation/wave-vi-first-playable`. Collections correction accepted on W6-10b; its integration is pending that Change. Neither correction is on main. Commissioned 2026-12-07, compact direct route. Prepared from main `331ac824af0dd204a9de9f052613a49e7a241863`; published and independently verified at `27cb2ed8e02bb20e0730460565ece339bfe4a392`. Owner commission relayed to Health covers the two bounded corrections and focused regression tests. [Health evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/WAVE-VII-REPOSITORY-HEALTH.md). No live operation or funded permission.

**Outcome:** accept well-formed Unicode collection name queries, refuse malformed input before SQL; keep built-in profile manifest/body reads inside the selected release tree and profile directory, refuse symlink and non-regular file paths before publication. Preserve limits, digest identity, existing public result shapes and valid relative nested profile paths. No new dependencies, migration, API redesign, external service, live publication, or skill-loader rewrite.

**Custody:** proposed `change/rh-maint-01` from `implementation/wave-vi-first-playable` (not direct-main); verify the relayed commission and exact actual target/worktree; resolve W6-10b custody once before editing its paths. W6-10b owns the two Collections paths, so the Wave VI coordinator must release those exact paths or incorporate the identical correction into W6-10b and attach its evidence here. No second writer or duplicate implementation. W6-02's publisher is Done at source scope and integrated into the Wave VI target; check that no active corrective writer owns the tool paths. W6-07, W6-03, WVW-R02 and financial work are excluded. The primary local coordinator performs the small edits and focused proof; no subagents or packet DAG.

## Exact source changes

### 1. Collections (RH08-01)

In `packages/platform/document-collections/src/collections/list-collections.ts::validateNameQuery` (L68–75), replace:

```ts
  if (q.includes('\0') || q.includes('\ud800') || q.includes('\udfff'))
```

with:

```ts
  if (q.includes('\0') || !q.isWellFormed())
```

Keep the current `{ kind: 'invalid-query', reason: 'nul' }` refusal for malformed text (existing public contract; no new API enum), NUL priority and 200 UTF-16-unit limit. This package's tsconfig uses ES2024; its test config extends it. Do not normalize/replace invalid input, alter escaped SQL LIKE, keyset/cursor or scope predicates.

In `packages/platform/document-collections/test/unit/list-collections.test.ts`, insert after the existing `overlong and nul name queries are refused without SQL` test:

```ts
test('name queries accept valid supplementary characters and reject lone surrogates', async () => {
  const valid = ['\u{10000}', '\u{1f3ff}', '\u{10ffff}', 'a\u{1f600}'];
  for (const q of valid) {
    assert.deepEqual(validateNameQuery(q), { ok: true, q });
    const fake = listFakeDb([]);
    assert.equal((await listCollections(fake.db, alice, { scope: 'mine', q })).kind, 'ok');
    assert.ok(fake.log.includes('select'));
  }
  for (const q of ['\ud800', '\ud801', '\udbff', '\udc00', '\udffe', '\udfff', '\udc00\ud800', 'a\ud801b']) {
    const fake = listFakeDb([]);
    assert.deepEqual(await listCollections(fake.db, alice, { scope: 'mine', q }), {
      kind: 'invalid-query', reason: 'nul',
    });
    assert.deepEqual(fake.log, []);
  }
  const limit = 'a'.repeat(MAX_NAME_QUERY_LENGTH - 2) + '\u{10000}';
  assert.deepEqual(validateNameQuery(limit), { ok: true, q: limit });
  assert.deepEqual(validateNameQuery(limit + 'a'), {
    ok: false, result: { kind: 'invalid-query', reason: 'too-long' },
  });
});
```

Format using existing project conventions. Existing NUL and overlength tests remain. No database needed; the test exercises the actual listing entry for valid and invalid queries, not a copied predicate.

### 2. Storyteller publication (RH08-02)

Current `tools/storyteller-publish/src/validate-release-tree.ts` L39–44, L100–104, L123–127 reads operator-selected content, including a manifest `profileFile` that currently permits arbitrary well-formed strings. `read-bounded.ts` L24–49 follows paths and checks only size. The existing private Content Packages `readSourceFile` demonstrates the native lstat/realpath/no-follow/inode checks; do not make a new cross-domain dependency for this operator tool.

In `read-bounded.ts`, replace the `open, readFile` import with:

```ts
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, win32 } from 'node:path';
```

Retain `ReleaseValidationError` and `decodeUtf8Fatal` exactly. Replace the old `readBoundedBytes` function with the following bounded contained reader. The caller passes a canonical absolute directory. Retire the unused `readBoundedUtf8` and `readUtf8File` exports after a tracked caller search confirms the local source/test consumers; if an actual additional consumer is found, adapt it to explicit root/path or stop on material scope conflict. Neither is a public package export.

```ts
export async function readBoundedBytes(
  root: string,
  logicalPath: string,
  maxBytes: number,
): Promise<Buffer> {
  const unsafe = () => new ReleaseValidationError('unsafe-source-path', 'profile source must be a contained regular file');
  const parts = logicalPath.split('/');
  if (
    logicalPath.includes('\\') || logicalPath.includes('\0') ||
    win32.parse(logicalPath).root !== '' ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) throw unsafe();
  if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) throw unsafe();

  let filePath = root;
  for (const [index, part] of parts.entries()) {
    filePath = join(filePath, part);
    const metadata = await lstat(filePath);
    if (index < parts.length - 1 ? !metadata.isDirectory() : !metadata.isFile()) throw unsafe();
  }
  const expected = await lstat(filePath);
  if (!expected.isFile() || await realpath(filePath) !== filePath) throw unsafe();
  if (expected.size > maxBytes) throw new ReleaseValidationError('file-too-large', `file exceeds ${maxBytes} bytes`);

  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.dev !== expected.dev || stat.ino !== expected.ino) throw unsafe();
    if (stat.size > maxBytes) throw new ReleaseValidationError('file-too-large', `file exceeds ${maxBytes} bytes`);
    if (stat.size === 0) throw new ReleaseValidationError('empty-file', 'file is empty');
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) throw new ReleaseValidationError('file-too-large', `file exceeds ${maxBytes} bytes`);
    if (offset !== stat.size) throw new ReleaseValidationError('read-error', 'file length changed while reading');
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}
```

Native Linux/WSL is the supported operator host. Explicitly reject a symlink/non-directory at the selected profile directory and any intermediate component; `lstat` does not follow a final symlink. The ordinary static-tree integrity boundary is not a claim of race-proof isolation from an actively hostile same-UID process mutating directory entries concurrently. No absolute path or parent traversal, Windows-rooted path or backslash variant admitted. No file data or arbitrary path echoed in `unsafe-source-path`. Preserve original maximum limits and fatal UTF-8/NUL and digest/length checks; nonregular source cannot be opened, and read size remains bounded even if the file grows. Missing paths remain failures, not fallback. No new path registry or file abstraction.

In `validate-release-tree.ts` change the fs import to `import { lstat, readdir, realpath } from 'node:fs/promises';`. Replace the initial profile/skill directory setup with:

```ts
    const root = await realpath(rootDir);
    const profilesDir = join(root, 'profiles');
    const skillsDir = join(root, 'skills');
    if (!(await lstat(profilesDir)).isDirectory() || await realpath(profilesDir) !== profilesDir) {
      throw new ReleaseValidationError('unsafe-source-path', 'profiles must be a contained directory');
    }
```

Replace `manifestPath` and its old read with:

```ts
      const manifestBytes = await readBoundedBytes(
        profileDir,
        'profile.json',
        MAX_MANIFEST_JSON_BYTES,
      );
```

Replace the `bodyPath` and its old read with:

```ts
      const bodyBytes = await readBoundedBytes(
        profileDir,
        manifest.profileFile,
        PROFILE_LIMITS.bodyBytes,
      );
```

Before filtering the `profiles` listing to directories, refuse any symbolic-link entry with `unsafe-source-path` (`profile directories must not be symbolic links`); the containment test covers it with a relocated, symlinked `novelist` directory.

The root selected explicitly by the operator may be resolved through `realpath`; aliases inside the profile tree are refused. No change to Mastra skill preparation or release digest definition. `runCheck`/`runPublish` already share `validateReleaseTree`; publish creates the database only after it succeeds. Keep that ordering.

### Focused publication regression

In `tools/storyteller-publish/test/publish.test.ts` extend the node:fs import with `mkdirSync, symlinkSync`, node:path import with `relative`, and import `ReleaseValidationError` from `../src/read-bounded.js`. Add the following test after the existing negative validation fixture test. All negative cases use matching bytes where applicable, so digest mismatches cannot falsely satisfy the refusal. Use actual filesystem operations in a private temporary directory, not mocked filesystem state.

```ts
test('profile source reads are confined to the profile tree', async (t) => {
  const cases = [
    'nested-file', 'parent-escape', 'absolute-path', 'symlink-body',
    'symlink-directory', 'symlink-manifest', 'nonregular-body', 'symlink-profiles',
  ] as const;
  for (const kind of cases) {
    await t.test(kind, async () => {
      const base = mkdtempSync(join(tmpdir(), 'storyteller-containment-'));
      try {
        const root = join(base, 'release');
        cpSync(contentRoot, root, { recursive: true });
        const profileDir = join(root, 'profiles/novelist');
        const manifestPath = join(profileDir, 'profile.json');
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as BuiltinManifest;
        const original = join(profileDir, manifest.profileFile);
        const outside = join(base, 'PROFILE.md');
        cpSync(original, outside);
        switch (kind) {
          case 'nested-file':
            mkdirSync(join(profileDir, 'nested'));
            cpSync(original, join(profileDir, 'nested/PROFILE.md'));
            manifest.profileFile = 'nested/PROFILE.md';
            break;
          case 'parent-escape':
            manifest.profileFile = relative(profileDir, outside);
            break;
          case 'absolute-path':
            manifest.profileFile = outside;
            break;
          case 'symlink-body':
            rmSync(original);
            symlinkSync(outside, original);
            break;
          case 'symlink-directory':
            symlinkSync(base, join(profileDir, 'alias'), 'dir');
            manifest.profileFile = 'alias/PROFILE.md';
            break;
          case 'symlink-manifest': {
            const outsideManifest = join(base, 'profile.json');
            cpSync(manifestPath, outsideManifest);
            rmSync(manifestPath);
            symlinkSync(outsideManifest, manifestPath);
            break;
          }
          case 'nonregular-body':
            rmSync(original);
            mkdirSync(original);
            break;
          case 'symlink-profiles': {
            const outsideProfiles = join(base, 'profiles');
            cpSync(join(root, 'profiles'), outsideProfiles, { recursive: true });
            rmSync(join(root, 'profiles'), { recursive: true });
            symlinkSync(outsideProfiles, join(root, 'profiles'), 'dir');
            break;
          }
        }
        if (kind !== 'symlink-manifest' && kind !== 'symlink-profiles') {
          writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');
        }
        const result = await validateReleaseTree(root);
        if (kind === 'nested-file') {
          assert.equal(result.ok, true);
        } else {
          assert.equal(result.ok, false);
          if (result.ok) throw new Error('expected refusal');
          assert.ok(result.error instanceof ReleaseValidationError);
          assert.equal(result.error.code, 'unsafe-source-path');
        }
        if (kind === 'parent-escape') {
          const refused = runCliFails(['publish', root, '--operator', 'test-operator'], { DATABASE_URL: '' });
          assert.equal(refused.status, 1);
          assert.match(refused.stderr, /unsafe-source-path/);
          assert.equal(refused.stdout, '');
        }
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    });
  }
});
```

Keep existing committed-tree success, body hash/length, malformed UTF-8, NUL and pre-database failure tests. Add a direct contained-reader size/empty regression only if existing tests do not witness the preserved bounds; use the existing private fixture, no general test framework. No live publish. If existing tests use actual unsupported symlink permissions, report that rather than skip a required negative.

## Focused proof and closure

- Before edits: confirm exact main/target HEAD, actual worktree/branch custody, `git grep` of `readBoundedBytes|readBoundedUtf8|readUtf8File` and affected `validateNameQuery` callers. Capture the old regression failures on the exact native test path when practical (or record why not). No tests on another agent's mutable dist.
- After edits: build the affected package prerequisites with existing Turbo/pnpm filtered build route in the owned checkout; run `pnpm --filter @offscreen/document-collections typecheck` and `pnpm --filter @offscreen/document-collections test`; `pnpm --filter @offscreen/storyteller-publish typecheck` and `pnpm --filter @offscreen/storyteller-publish test`. Existing tests are provider-free and DB-free; use a clean test environment without a real DATABASE_URL or provider credential. Only the invalid-content `publish` CLI case is permitted. Focused lint/format and `git diff --check` per current repository tools. Exact actual counts and failures, not just exit status. No broad build or native suite required for these two validation fixes. Existing W6-02/10b acceptance gates are unchanged.
- Five source/test paths maximum (two Collections, three publisher) plus this record and necessary existing code-adjacent documentation only if it contradicts the corrected contract. No manifest/lock/dependency change. A focused independent reviewer checks the actual diff, file confinement, absence of SQL on invalid input, no behavior/digest regression and proofs. Record the receipt here and join the existing Wave VI target under its custody; no main release without applicable current authority. Stop only the affected scope on overlapping writer, a material contradiction, or failed required proof.

## Receipt (2026-12-07)

**Custody.** `list-collections.ts` and its test exist only on `change/w6-10b-library`, not on the Wave VI target. That worktree was clean with no active writer (last commit 00:01 the same day), so the Collections correction went into W6-10b and joins with it. The publisher correction has its own branch from target `fc1c53e3a`; no other ref changes the tool paths. The branch name carries a slug because the branch guard requires one.

| Part | Branch and commit | Base |
| --- | --- | --- |
| Collections | `change/w6-10b-library` `cacb7a4a0ada4b63c25c2f9ac6c562a333b9ac2a` | `47d41be72` |
| Publisher | `change/rh-maint-01-input-correctness` `21513303c44c1afd9326bcac52afe448e35bdb80` | `fc1c53e3a` |

- **Collections:** new test failed on the old source; typecheck PASS; unit 184/184; eslint and `git diff --check` PASS. Prettier already warned on the source file at base and the two files were not reformatted. Integration NOT RUN.
- **Publisher:** on the original source the seven negative containment cases failed and the nested-file case passed. Review of `ee4f7817b` returned REVISE: a symlinked profile directory was skipped, not refused. The regression for it failed on `ee4f7817b` and passes at `21513303c`; typecheck PASS and tests 17/17 with no `DATABASE_URL`; eslint, prettier and `git diff --check` PASS. A reader test covers the empty and size bounds. Whole publisher diff from base: 3 files, +269/−59, including formatting of some previously unformatted lines. No live publish.
- **Unchanged limit:** the skills tree is read by the skill loader, outside this correction.
- **Independent review:** Collections `cacb7a4a0` ACCEPT, recorded in the W6-10b packet on its branch (`2efafd8ef`); it releases and accepts nothing else in W6-10b. Publisher `ee4f7817b` REVISE, then `21513303c` ACCEPT with 0 Critical and 0 High (verdicts relayed in chat).
- **Merged-tree checks:** `4b0b59f6d` (candidate with target `9f124d1c8`): publisher tests 17/17, typecheck, eslint, prettier PASS; dependency-cruiser over the tool, no violations. Native and live publish NOT RUN.
- **Remaining, owned by W6-10b:** integration of the Collections correction. Its coordinator also reconciles the W6-10b packet header, which still reads PLANNED — not commissioned, at the Wave VI register.

## Reconciliation ledger

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | input correctness only |
| Technical | unchanged: existing limits, digest identity and result shapes kept | review ACCEPT |
| Code | publisher changed and integrated into Wave VI; Collections changed on W6-10b, integration pending | receipt above |
| Related | Wave VI register, health record, open index and change ledger | this closure |
