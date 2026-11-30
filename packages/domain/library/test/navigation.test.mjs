import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { isAllowedMetadataTriple } from '../dist/contracts/index.js';
import { parseDescriptor } from '../dist/contracts/knowledge.js';
import {
  cursorMatchesBrowseRequest,
  cursorMatchesFindRequest,
  fitPageToSerializedByteCap,
  prefixDescendantRange,
} from '../dist/internal/selection.js';
import { LibraryError } from '../dist/server/capture.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const NAVIGATION_SOURCE = join(MODULE_DIR, '../src/server/navigation.ts');
const SELECTION_SOURCE = join(MODULE_DIR, '../src/internal/selection.ts');

const DIGEST_ROOT =
  '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023';
const DIGEST_ATTACHMENTS =
  '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485';

const ATTACHMENT_ID = '00000000-0000-4000-8000-000000000009';
const MEMBER_VERSION_BASE = '00000000-0000-4000-8000-000000000020';

const LIB_E12_DEFERRED_PROOF = Object.freeze([
  'native selected-version SQL',
  'CONSTRUCTION §5.2 fresh-snapshot race',
  'two-session authorization race',
  'rollback',
  'origin',
]);

function importLines(source) {
  return source.split('\n').filter((line) => /^\s*import\s/.test(line));
}

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof LibraryError);
    assert.equal(error.code, code);
    return true;
  });
}

function missionScope(overrides = {}) {
  return {
    ownerId: 'owner',
    campaignId: '00000000-0000-4000-8000-000000000001',
    operationId: '00000000-0000-4000-8000-000000000002',
    missionId: '00000000-0000-4000-8000-000000000003',
    ...overrides,
  };
}

function knowledgeView(overrides = {}) {
  return {
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: DIGEST_ROOT,
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: DIGEST_ATTACHMENTS,
    },
    ...overrides,
  };
}

const grants = [
  [
    ATTACHMENT_ID,
    '00000000-0000-4000-8000-00000000000a',
    1,
    '00000000-0000-4000-8000-00000000000b',
    1,
  ],
];

function revision(index) {
  const docSuffix = (0x100 + index).toString(16).padStart(12, '0');
  const revisionId = createHash('sha256').update(`lib-e1-r01-nav-revision-${index}`).digest('hex');
  return {
    documentId: `00000000-0000-4000-8000-${docSuffix}`,
    revisionId,
    generation: 1,
  };
}

function loreDescriptor(index) {
  const suffix = index.toString(16).padStart(8, '0');
  const memberVersionId = `00000000-0000-4000-8000-${(0x100 + index).toString(16).padStart(12, '0')}`;
  return parseDescriptor({
    handle: {
      view: knowledgeView(),
      attachmentId: ATTACHMENT_ID,
      memberVersionId,
    },
    path: `lore/volume-${suffix}.md`,
    title: `Volume ${index}`,
    role: 'lore',
    authority: 'canon',
    visibility: 'storyteller-private',
    revision: revision(index),
  });
}

function buildCursor(overrides = {}) {
  return {
    format: 'library.cursor.v1',
    scope: missionScope(),
    view: knowledgeView(),
    attachmentId: ATTACHMENT_ID,
    prefix: 'lore',
    query: null,
    limit: 32,
    grants,
    lastPath: 'lore/volume-00000001.md',
    ...overrides,
  };
}

function functionBody(source, name, { exported = true } = {}) {
  const patterns = exported
    ? [`export async function ${name}`, `export function ${name}`]
    : [`async function ${name}`, `function ${name}`];
  let start = -1;
  for (const pattern of patterns) {
    const idx = source.indexOf(pattern);
    if (idx >= 0) {
      start = idx;
      break;
    }
  }
  assert.ok(start >= 0, `missing function ${name}`);
  const paramOpen = source.indexOf('(', start);
  let parenDepth = 0;
  let paramClose = -1;
  for (let i = paramOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  let scan = paramClose + 1;
  while (scan < source.length && /\s/.test(source[scan])) {
    scan += 1;
  }
  let openBrace = -1;
  if (source[scan] === ':') {
    scan += 1;
    let angleDepth = 0;
    for (let i = scan; i < source.length; i += 1) {
      const ch = source[i];
      if (ch === '<') {
        angleDepth += 1;
      } else if (ch === '>') {
        angleDepth -= 1;
      } else if (ch === '{' && angleDepth === 0) {
        openBrace = i;
        break;
      }
    }
  } else if (source[scan] === '{') {
    openBrace = scan;
  }
  assert.ok(openBrace >= 0, `missing body for ${name}`);
  let depth = 0;
  for (let i = openBrace; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openBrace, i + 1);
      }
    }
  }
  throw new Error(`unterminated body for ${name}`);
}

describe('navigation selection helpers', () => {
  it('prefixDescendantRange: empty prefix is null bounds; nonempty p uses p/ and p0', () => {
    assert.deepEqual(prefixDescendantRange(''), { lower: null, upper: null });
    assert.deepEqual(prefixDescendantRange('lore'), {
      lower: 'lore/',
      upper: 'lore0',
    });
  });

  it('astral UTF-8 C-order: U+1F600 follows ASCII; differs from UTF-16 code-unit order', () => {
    const asciiTail = 'lore/z-last.md';
    const emojiTail = `lore/${'\u{1F600}'}-after-ascii.md`;
    const asciiBytes = Buffer.from(asciiTail, 'utf8');
    const emojiBytes = Buffer.from(emojiTail, 'utf8');
    assert.ok(Buffer.compare(asciiBytes, emojiBytes) < 0, 'ASCII tail precedes astral tail in UTF-8');

    const fullwidthTail = 'lore/\uFF00-gap.md';
    const astralTail = `lore/${'\u{1F600}'}-gap.md`;
    const fwBytes = Buffer.from(fullwidthTail, 'utf8');
    const astralBytes = Buffer.from(astralTail, 'utf8');
    assert.ok(Buffer.compare(fwBytes, astralBytes) < 0, 'UTF-8 orders fullwidth before astral');
  assert.notEqual(
    Math.sign(fullwidthTail.localeCompare(astralTail)),
    Math.sign(Buffer.compare(fwBytes, astralBytes)),
    'UTF-16 code-unit order diverges from UTF-8 byte order',
  );
  });

  it('cursor equality rejects scope, view, attachment, prefix, query, limit, or grant drift', () => {
    const cursor = buildCursor();
    const scope = missionScope();
    const view = knowledgeView();
    const browseInput = { attachmentId: ATTACHMENT_ID, prefix: 'lore', limit: 32 };
    const findInput = { ...browseInput, query: 'telvanni' };

    assert.equal(
      cursorMatchesBrowseRequest(cursor, scope, view, browseInput, grants),
      true,
    );
    assert.equal(
      cursorMatchesFindRequest(
        buildCursor({ query: 'telvanni' }),
        scope,
        view,
        findInput,
        grants,
      ),
      true,
    );

    assert.equal(
      cursorMatchesBrowseRequest(cursor, missionScope({ ownerId: 'other' }), view, browseInput, grants),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(
        cursor,
        scope,
        knowledgeView({
          storyRoot: { ...knowledgeView().storyRoot, digest: 'f'.repeat(64) },
        }),
        browseInput,
        grants,
      ),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(
        cursor,
        scope,
        view,
        { ...browseInput, attachmentId: '00000000-0000-4000-8000-00000000ff99' },
        grants,
      ),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(cursor, scope, view, { ...browseInput, prefix: 'quests' }, grants),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(
        buildCursor({ query: 'stray' }),
        scope,
        view,
        browseInput,
        grants,
      ),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(cursor, scope, view, { ...browseInput, limit: 8 }, grants),
      false,
    );
    assert.equal(
      cursorMatchesBrowseRequest(
        cursor,
        scope,
        view,
        browseInput,
        [[ATTACHMENT_ID, '00000000-0000-4000-8000-00000000aa99', 2, '00000000-0000-4000-8000-0000000000bb', 2]],
      ),
      false,
    );
  });

  it('fitPageToSerializedByteCap keeps continuation when a later descriptor is omitted', () => {
    const entries = Array.from({ length: 120 }, (_, index) => loreDescriptor(index + 1));
    const page = fitPageToSerializedByteCap({
      entries,
      hasMoreFromQuery: true,
      buildContinuation: (lastPath) => buildCursor({ lastPath, query: null }),
    });
    assert.ok(page.entries.length > 0);
    assert.ok(page.entries.length < entries.length);
    assert.ok(page.continuation !== null);
    assert.equal(page.continuation.lastPath, page.entries[page.entries.length - 1].path);
  });

  it('fitPageToSerializedByteCap throws limit-exceeded when one descriptor page exceeds 65536 UTF-8 bytes', () => {
    const base = loreDescriptor(1);
    const oversized = {
      ...base,
      title: 'x'.repeat(70_000),
    };
    assertLibraryError(
      () =>
        fitPageToSerializedByteCap({
          entries: [oversized],
          hasMoreFromQuery: false,
          buildContinuation: (lastPath) => buildCursor({ lastPath }),
        }),
      'limit-exceeded',
    );
  });
});

describe('navigation source discriminators', () => {
  const navigationSource = () => readFileSync(NAVIGATION_SOURCE, 'utf8');
  const selectionSource = () => readFileSync(SELECTION_SOURCE, 'utf8');

  it('hidden selected member: player-known lore/canon rejected; paginate filters after membership query', () => {
    assert.equal(isAllowedMetadataTriple('lore', 'canon', 'player-known'), false);
    assert.equal(isAllowedMetadataTriple('lore', 'canon', 'storyteller-private'), true);

    const nav = navigationSource();
    const queryMembershipBody = functionBody(nav, 'queryMembership', { exported: false });
    const paginateBody = functionBody(nav, 'paginateShelf', { exported: false });
    assert.doesNotMatch(queryMembershipBody, /isAllowedMetadataTriple/);
    assert.match(paginateBody, /isAllowedMetadataTriple/);
    const membershipIdx = nav.indexOf('async function queryMembership');
    const paginateIdx = nav.indexOf('async function paginateShelf');
    assert.ok(membershipIdx < paginateIdx);
  });

  it('corrupt born slot: queryMembership marks broken when version_id is null; paginate throws corrupt', () => {
    const nav = navigationSource();
    assert.match(nav, /version_id === undefined \|\| raw\.version_id === null/);
    assert.match(nav, /const broken = rows\.some\(\(raw\) => raw\.version_id === undefined \|\| raw\.version_id === null\)/);
    const paginateBody = functionBody(nav, 'paginateShelf', { exported: false });
    assert.match(paginateBody, /if \(broken\) \{[\s\S]*throw new LibraryError\('corrupt'\)/);
  });

  it('literal search: find passes query to matchesMetadataQuery without SQL LIKE', () => {
    const nav = navigationSource();
    const findBody = functionBody(nav, 'find');
    assert.match(findBody, /input\.query/);
    assert.doesNotMatch(nav, /\bLIKE\b/);
    assert.match(nav, /function matchesMetadataQuery/);
    assert.match(nav, /row\.title\.includes\(query\) \|\| row\.path\.includes\(query\)/);
    const paginateBody = functionBody(nav, 'paginateShelf', { exported: false });
    assert.match(paginateBody, /matchesMetadataQuery\(row, query\)/);
  });

  it('compare projection: 4096-byte slices, second read transaction before return, no consultationId', () => {
    const nav = navigationSource();
    assert.match(nav, /const COMPARE_SLICE_LENGTH = 4096/);
    const compareBody = functionBody(nav, 'compare');
    assert.match(compareBody, /takeScalarSlice\([\s\S]*COMPARE_SLICE_LENGTH/);
    const firstTx = compareBody.indexOf('deps.database.transaction');
    const secondTx = compareBody.indexOf('deps.database.transaction', firstTx + 1);
    assert.ok(firstTx >= 0 && secondTx > firstTx);
    const returnIdx = compareBody.lastIndexOf('return {');
    assert.ok(returnIdx > secondTx);
    assert.match(compareBody.slice(returnIdx), /sameRevision/);
    assert.match(compareBody.slice(returnIdx), /sameContent/);
    assert.doesNotMatch(compareBody.slice(returnIdx), /consultationId/);
  });

  it('history discriminator: readPassage has no caller root parameter; selects passage binding handle', () => {
    const nav = navigationSource();
    assert.match(
      nav,
      /export async function readPassage\(\s*deps: NavigationDependencies,\s*bound: BoundHistoryReadScope,\s*remainingMs: number,/,
    );
    assert.doesNotMatch(
      nav,
      /export async function readPassage\([\s\S]*?\)\s*:\s*Promise[\s\S]*?\broot\b/,
    );
    const readPassageBody = functionBody(nav, 'readPassage');
    assert.match(readPassageBody, /selectHistoryPassageMember/);
    assert.doesNotMatch(readPassageBody, /forgedRoot|callerRoot|extraRoot/);
    const passageMemberBody = functionBody(nav, 'selectHistoryPassageMember', {
      exported: false,
    });
    assert.match(passageMemberBody, /binding\.passageHandle/);
    assert.match(passageMemberBody, /assertHandleView\(binding\.passageHandle/);
  });

  it('stale second operand: compare final transaction checks both operands before equality return', () => {
    const nav = navigationSource();
    const compareBody = functionBody(nav, 'compare');
    assert.match(compareBody, /compareOperandsMatch\(capture\.left, left\)/);
    assert.match(compareBody, /compareOperandsMatch\(capture\.right, right\)/);
    const compareOperandsBody = functionBody(nav, 'compareOperandsMatch', { exported: false });
    assert.match(compareOperandsBody, /membersMatch/);
    assert.match(compareOperandsBody, /artifactsMatch/);
    const guardIdx = compareBody.indexOf('!compareOperandsMatch(capture.left, left)');
    const returnIdx = compareBody.lastIndexOf('return {');
    assert.ok(guardIdx >= 0 && guardIdx < returnIdx);
  });

  it('private receipt: superseded branch omits requestDigest', () => {
    const nav = navigationSource();
    assert.match(
      nav,
      /return \{ disposition: 'superseded', invocationId \};/,
    );
    const discloseBody = functionBody(nav, 'discloseMutationReceipt');
    const supersededReturn = discloseBody.match(
      /return \{ disposition: 'superseded', invocationId \};/,
    );
    assert.ok(supersededReturn);
    assert.doesNotMatch(supersededReturn[0], /requestDigest/);
  });

  it('selection source read for prefix/cursor helpers matches dist exports', () => {
    const sel = selectionSource();
    assert.match(sel, /export function prefixDescendantRange/);
    assert.match(sel, /export function cursorMatchesBrowseRequest/);
    assert.match(sel, /export function fitPageToSerializedByteCap/);
  });
});

describe('LIB-E1-12 boundary', () => {
  it('native selected-version SQL and CONSTRUCTION §5.2 fresh-snapshot race were not executed in this module', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const imports = importLines(moduleSource).join('\n');
    assert.ok(!imports.includes('@offscreen/db'), 'must not import @offscreen/db');
    assert.ok(
      !imports.includes('@offscreen/document-versioning'),
      'must not import @offscreen/document-versioning',
    );
    assert.doesNotMatch(imports, /\bDatabase\b/);
    assert.doesNotMatch(imports, /document-versioning/i);
    assert.doesNotMatch(imports, /\bsql\b/i);

    for (const scope of LIB_E12_DEFERRED_PROOF) {
      assert.match(moduleSource, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(moduleSource, /LIB-E1-12/);
    assert.match(
      moduleSource,
      /native selected-version SQL and CONSTRUCTION §5\.2 fresh-snapshot race were not executed/,
    );
  });
});