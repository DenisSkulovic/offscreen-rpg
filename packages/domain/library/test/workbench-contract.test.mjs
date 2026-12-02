import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  assertConsultationSourceRole,
  sha256Utf8Slice,
  takeEvidenceSlice,
  verifyConsultationEvidenceBytes,
} from '../dist/internal/evidence.js';
import { LibraryError } from '../dist/server/capture.js';
import { mutationCommitment } from '../dist/server/identity-codec.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const WORKBENCH_ARTIFACTS_SOURCE = join(MODULE_DIR, '../src/server/workbench/artifacts.ts');
const WORKBENCH_RESERVATION_SOURCE = join(MODULE_DIR, '../src/server/workbench/reservation.ts');

const DIGEST_MUTATION =
  'dca8a9353079f5e2514836114cf2b5f22c5e1e05c420b7cd02109cbcbbc8e0c5';

const CANONICAL_MUTATION = String.raw`["library.mutation.v1",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],"00000000-0000-4000-8000-000000000011","00000000-0000-4000-8000-00000000001d",0,["create-scratch","note","𐀀\u0000\n\\u0000"]]`;

const MUTATION_BODY = '𐀀\u0000\n\\u0000';

const LIB_E12_DEFERRED_PROOF = Object.freeze([
  'lost permit ACK',
  'concurrent reservation',
]);

const missionScope = {
  ownerId: 'owner',
  campaignId: '00000000-0000-4000-8000-000000000001',
  operationId: '00000000-0000-4000-8000-000000000002',
  missionId: '00000000-0000-4000-8000-000000000003',
};

const STAGE_ID = '00000000-0000-4000-8000-000000000011';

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

function mutationRequest(overrides = {}) {
  return {
    invocationId: '00000000-0000-4000-8000-00000000001d',
    expectedFence: 0,
    mutation: {
      kind: 'create-scratch',
      title: 'note',
      body: MUTATION_BODY,
    },
    ...overrides,
  };
}

function storyView() {
  return {
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: '0000000000000000000000000000000000000000000000000000000000000001',
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  };
}

function sourceHandle(view = storyView()) {
  return {
    view,
    attachmentId: '00000000-0000-4000-8000-000000000009',
    memberVersionId: '00000000-0000-4000-8000-00000000000c',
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
    if (ch === '(') parenDepth += 1;
    if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  assert.ok(paramClose >= 0, `missing closing paren for ${name}`);
  const braceOpen = source.indexOf('{', paramClose);
  assert.ok(braceOpen >= 0, `missing body for ${name}`);
  let braceDepth = 0;
  for (let i = braceOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') braceDepth += 1;
    if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth === 0) {
        return source.slice(braceOpen, i + 1);
      }
    }
  }
  throw new Error(`unterminated body for ${name}`);
}

function consultationFixtures() {
  const view = storyView();
  const handle = sourceHandle(view);
  const projectedText = 'Source line for evidence slice.';
  const slice = takeEvidenceSlice(projectedText, 0, 1, 'markdown.v1');
  const sliceDigest = sha256Utf8Slice(slice.text);
  const evidence = {
    handle,
    relation: 'supports',
    projectionId: 'markdown.v1',
    offset: 0,
    length: 1,
    consultationId: '00000000-0000-4000-8000-00000000000d',
    sliceSha256: sliceDigest,
  };
  const record = {
    consultationId: evidence.consultationId,
    scope: missionScope,
    handle,
    projectionId: 'markdown.v1',
    offset: 0,
    actualLength: 1,
    sliceSha256: sliceDigest,
    capturedGrantTuples: [],
  };
  const projected = { text: projectedText, projectionId: 'markdown.v1' };
  return { evidence, record, projected, sliceDigest };
}

describe('PROOF §3.1 mutation binding', () => {
  it('mutation commitment matches golden digest and canonical NUL encoding', () => {
    const result = mutationCommitment(missionScope, STAGE_ID, mutationRequest());
    assert.equal(result.digest, DIGEST_MUTATION);
    assert.equal(result.canonical, CANONICAL_MUTATION);
    const jsonNul = result.canonical.indexOf('\\u0000');
    const literalBackslashU = result.canonical.indexOf('\\\\u0000');
    assert.ok(jsonNul >= 0, 'canonical must contain JSON \\u0000 escape for real NUL');
    assert.ok(literalBackslashU >= 0, 'canonical must contain escaped literal \\u0000 sequence');
    assert.notEqual(jsonNul, literalBackslashU);
    assert.ok(jsonNul < literalBackslashU);
  });

  it('substituted invocation changes mutation commitment digest', () => {
    const issued = mutationCommitment(missionScope, STAGE_ID, mutationRequest());
    const substituted = mutationCommitment(
      missionScope,
      STAGE_ID,
      mutationRequest({
        invocationId: '00000000-0000-4000-8000-00000000001e',
      }),
    );
    assert.notEqual(substituted.digest, issued.digest);
    assert.equal(issued.digest, DIGEST_MUTATION);
  });

  it('changed body changes mutation commitment digest', () => {
    const issued = mutationCommitment(missionScope, STAGE_ID, mutationRequest());
    const changed = mutationCommitment(missionScope, STAGE_ID, {
      ...mutationRequest(),
      mutation: {
        kind: 'create-scratch',
        title: 'note',
        body: `${MUTATION_BODY}x`,
      },
    });
    assert.notEqual(changed.digest, issued.digest);
    assert.equal(issued.digest, DIGEST_MUTATION);
  });
});

describe('consultation evidence discriminators', () => {
  it('private-possibility source role with relation supports throws not-eligible', () => {
    const { evidence } = consultationFixtures();
    const scratchMutation = {
      kind: 'create-scratch',
      title: 'note',
      body: 'text',
    };
    assertLibraryError(
      () => assertConsultationSourceRole(scratchMutation, evidence, 'private-possibility'),
      'not-eligible',
    );
    const candidateMutation = {
      kind: 'create-candidate',
      path: 'draft.md',
      role: 'private-possibility',
      title: 'Draft',
      body: 'text',
      provenance: [evidence],
    };
    assertLibraryError(
      () => assertConsultationSourceRole(candidateMutation, evidence, 'lore'),
      'not-eligible',
    );
  });

  it('fabricated slice digest throws not-eligible', () => {
    const { evidence, record, projected } = consultationFixtures();
    const forged = {
      ...evidence,
      sliceSha256: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    };
    assertLibraryError(
      () => verifyConsultationEvidenceBytes(forged, record, projected),
      'not-eligible',
    );
  });

  it('fabricated range throws not-eligible', () => {
    const { evidence, record, projected } = consultationFixtures();
    const outOfRange = {
      ...evidence,
      offset: 100,
      length: 1,
    };
    assertLibraryError(
      () => verifyConsultationEvidenceBytes(outOfRange, record, projected),
      'not-eligible',
    );
  });
});

describe('CONTRACT §5.1 receipt variants (workbench source)', () => {
  it('discarded and superseded returns expose only disposition and invocationId', () => {
    const artifactsSource = readFileSync(WORKBENCH_ARTIFACTS_SOURCE, 'utf8');
    const reservationSource = readFileSync(WORKBENCH_RESERVATION_SOURCE, 'utf8');

    const projectBody = functionBody(artifactsSource, 'projectMutationReceipt');
    const discardedReturn = projectBody.match(
      /return \{ disposition: 'discarded', invocationId \};/,
    );
    assert.ok(discardedReturn, 'discarded return literal');
    assert.doesNotMatch(discardedReturn[0], /requestDigest/);
    assert.doesNotMatch(discardedReturn[0], /settledFence/);
    assert.doesNotMatch(discardedReturn[0], /artifact/);
    assert.doesNotMatch(discardedReturn[0], /body/);

    const supersededMatches = [
      ...projectBody.matchAll(/return \{ disposition: 'superseded', invocationId(?:: request\.invocationId)? \};/g),
    ];
    assert.ok(supersededMatches.length >= 1, 'superseded return literal in projectMutationReceipt');
    for (const match of supersededMatches) {
      assert.doesNotMatch(match[0], /requestDigest/);
      assert.doesNotMatch(match[0], /settledFence/);
      assert.doesNotMatch(match[0], /artifact/);
      assert.doesNotMatch(match[0], /body/);
    }

    const reserveBody = functionBody(reservationSource, 'runMutationReserveTransaction', { exported: false });
    const reserveDiscarded = reserveBody.match(
      /return \{\s*disposition: 'discarded',\s*invocationId: request\.invocationId,\s*\};/,
    );
    assert.ok(reserveDiscarded, 'discard-only reserve return');
    assert.doesNotMatch(reserveDiscarded[0], /requestDigest/);
    assert.doesNotMatch(reserveDiscarded[0], /settledFence/);
    assert.doesNotMatch(reserveDiscarded[0], /artifact/);
    assert.doesNotMatch(reserveDiscarded[0], /body/);
  });

  it('issued invocation binding is checked before any mutation row insert', () => {
    const reservationSource = readFileSync(WORKBENCH_RESERVATION_SOURCE, 'utf8');
    const reserveBody = functionBody(reservationSource, 'runMutationReserveTransaction', { exported: false });
    const bindingIdx = reserveBody.indexOf('assertInvocationBinding');
    const insertIdx = reserveBody.indexOf('.insert(libraryMutation)');
    assert.ok(bindingIdx >= 0, 'assertInvocationBinding present');
    assert.ok(insertIdx >= 0, 'libraryMutation insert present');
    assert.ok(bindingIdx < insertIdx, 'binding mismatch must refuse before insert');
  });
});

describe('LIB-E1-12 boundary', () => {
  it('lost permit ACK and concurrent reservation remain deferred — not marked passed', () => {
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
      /lost permit ACK and concurrent reservation remain deferred/,
    );
    assert.doesNotMatch(moduleSource, /\bnative PASS\b/i);
  });
});