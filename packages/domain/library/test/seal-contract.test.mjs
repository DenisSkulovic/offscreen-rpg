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
import { commitmentSeal } from '../dist/server/identity-codec.js';
import { LibraryError } from '../dist/server/capture.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const WORKBENCH_FACADE_SOURCE = join(MODULE_DIR, '../src/server/workbench.ts');
const WORKBENCH_ARTIFACTS_SOURCE = join(MODULE_DIR, '../src/server/workbench/artifacts.ts');
const WORKBENCH_SEAL_SOURCE = join(MODULE_DIR, '../src/server/workbench/seal.ts');

const DIGEST_SEAL =
  '78bc488a29482fe858a216fa26dffe585e85f027523e3a3f12e8e5b6a4ac1526';

const CANONICAL_SEAL = String.raw`["library.seal.v1","00000000-0000-4000-8000-000000000015",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000011",1,["00000000-0000-4000-8000-000000000014","0000000000000000000000000000000000000000000000000000000000000005"],[["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000a",1,"00000000-0000-4000-8000-00000000000b",1]],[[["00000000-0000-4000-8000-000000000011","00000000-0000-4000-8000-000000000012","00000000-0000-4000-8000-000000000013"],"lore/𐀀.md",null,["00000000-0000-4000-8000-000000000005","00000000-0000-4000-8000-00000000000e","0000000000000000000000000000000000000000000000000000000000000004",1],["lore","canon","storyteller-private","Lore",[[[[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000c"],"supports","markdown.v1",0,1,"00000000-0000-4000-8000-00000000000d","0000000000000000000000000000000000000000000000000000000000000003"]]]]],[[[[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000c"],"supports","markdown.v1",0,1,"00000000-0000-4000-8000-00000000000d","0000000000000000000000000000000000000000000000000000000000000003"]]]`;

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

const grants = [
  [
    '00000000-0000-4000-8000-000000000009',
    '00000000-0000-4000-8000-00000000000a',
    1,
    '00000000-0000-4000-8000-00000000000b',
    1,
  ],
];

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

function loreEvidence(view = storyView()) {
  return {
    handle: {
      view,
      attachmentId: '00000000-0000-4000-8000-000000000009',
      memberVersionId: '00000000-0000-4000-8000-00000000000c',
    },
    relation: 'supports',
    projectionId: 'markdown.v1',
    offset: 0,
    length: 1,
    consultationId: '00000000-0000-4000-8000-00000000000d',
    sliceSha256: '0000000000000000000000000000000000000000000000000000000000000003',
  };
}

function loreMetadata(view = storyView()) {
  return {
    role: 'lore',
    authority: 'canon',
    visibility: 'storyteller-private',
    title: 'Lore',
    provenance: [loreEvidence(view)],
  };
}

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof LibraryError);
    assert.equal(error.code, code);
    return true;
  });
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
  const handle = {
    view,
    attachmentId: '00000000-0000-4000-8000-000000000009',
    memberVersionId: '00000000-0000-4000-8000-00000000000c',
  };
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

describe('PROOF §3.1 seal commitment binding', () => {
  it('seal commitment matches golden digest and canonical tuple', () => {
    const view = storyView();
    const result = commitmentSeal({
      sealId: '00000000-0000-4000-8000-000000000015',
      scope: missionScope,
      view,
      stageId: '00000000-0000-4000-8000-000000000011',
      fence: 1,
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      capturedGrantTuples: grants,
      selected: [
        {
          artifact: {
            stageId: '00000000-0000-4000-8000-000000000011',
            artifactId: '00000000-0000-4000-8000-000000000012',
            versionId: '00000000-0000-4000-8000-000000000013',
          },
          targetPath: 'lore/𐀀.md',
          baseVersionId: null,
          scopeId: '00000000-0000-4000-8000-000000000005',
          revision: {
            documentId: '00000000-0000-4000-8000-00000000000e',
            revisionId: '0000000000000000000000000000000000000000000000000000000000000004',
            generation: 1,
          },
          metadata: loreMetadata(view),
        },
      ],
      evidence: [loreEvidence(view)],
    });
    assert.equal(result.digest, DIGEST_SEAL);
    assert.equal(result.canonical, CANONICAL_SEAL);
  });

  it('substituted body digest changes seal commitment digest', () => {
    const view = storyView();
    const base = {
      sealId: '00000000-0000-4000-8000-000000000015',
      scope: missionScope,
      view,
      stageId: '00000000-0000-4000-8000-000000000011',
      fence: 1,
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      capturedGrantTuples: grants,
      selected: [],
      evidence: [],
    };
    const issued = commitmentSeal(base);
    const substituted = commitmentSeal({
      ...base,
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      },
    });
    assert.notEqual(substituted.digest, issued.digest);
    assert.notEqual(substituted.digest, DIGEST_SEAL);
  });
});

describe('seal verify preconditions (pure / source)', () => {
  it('scratch active pointer is refused via candidate-only load', () => {
    const source = readFileSync(WORKBENCH_SEAL_SOURCE, 'utf8');
    const verifyBody = functionBody(source, 'verifySealBodyTransaction', { exported: false });
    assert.match(verifyBody, /loadActiveArtifactVersion\([\s\S]*?'candidate'/);
    const commitBody = functionBody(source, 'runCommitSealTransaction', { exported: false });
    assert.match(commitBody, /loadActiveArtifactVersion\([\s\S]*?'candidate'/);
  });

  it('duplicate target path detection refuses conflict in verify and commit paths', () => {
    const source = readFileSync(WORKBENCH_SEAL_SOURCE, 'utf8');
    const verifyBody = functionBody(source, 'verifySealBodyTransaction', { exported: false });
    assert.match(verifyBody, /seenTargets\.has\(versionRow\.targetPath\)/);
    assert.match(verifyBody, /throw new LibraryError\('conflict'\)/);
    const commitBody = functionBody(source, 'runCommitSealTransaction', { exported: false });
    assert.match(commitBody, /seenTargets\.has\(versionRow\.targetPath\)/);
  });

  it('stale active version pointer mismatch is refused before seal insert', () => {
    const source = readFileSync(WORKBENCH_ARTIFACTS_SOURCE, 'utf8');
    const loader = functionBody(source, 'loadActiveArtifactVersion', { exported: true });
    assert.match(
      loader,
      /pointer\.versionId\) !== ref\.versionId[\s\S]*throw new LibraryError\('not-found'\)/,
    );
  });

  it('fabricated consultation slice is refused off-lock', () => {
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

  it('private-possibility source role with supports relation is refused', () => {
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
  });
});

describe('CONTRACT §5.2 commitSeal transaction (workbench source)', () => {
  it('inserts library_seal and sets stage sealed inside one seal transaction', () => {
    const source = readFileSync(WORKBENCH_SEAL_SOURCE, 'utf8');
    const commitBody = functionBody(source, 'runCommitSealTransaction', { exported: false });
    const txOpen = commitBody.indexOf("libraryPolicy('seal'");
    const insertIdx = commitBody.indexOf('.insert(librarySeal)');
    const sealedIdx = commitBody.indexOf("state: 'sealed'");
    assert.ok(txOpen >= 0, 'seal policy transaction present');
    assert.ok(insertIdx >= 0, 'librarySeal insert present');
    assert.ok(sealedIdx >= 0, 'stage sealed update present');
    assert.ok(insertIdx < sealedIdx, 'insert seal before stage transition');
    assert.doesNotMatch(commitBody, /versioning\.create/);
    assert.doesNotMatch(commitBody, /versioning\.revise/);
  });

  it('recomputes commitmentSeal before insert and refuses digest mismatch', () => {
    const source = readFileSync(WORKBENCH_SEAL_SOURCE, 'utf8');
    const commitBody = functionBody(source, 'runCommitSealTransaction', { exported: false });
    const recomputeIdx = commitBody.indexOf('const sealCommitment = commitmentSeal({');
    const mismatchIdx = commitBody.indexOf('sealCommitment.digest !== captured.sealCommitment.digest');
    const insertIdx = commitBody.indexOf('.insert(librarySeal)');
    assert.ok(recomputeIdx >= 0, 'commitmentSeal recompute present');
    assert.ok(mismatchIdx >= 0, 'digest mismatch guard present');
    assert.ok(recomputeIdx < insertIdx, 'recompute commitment before insert');
    assert.ok(mismatchIdx < insertIdx, 'digest guard before insert');
  });

  it('exact replay returns existing seal without stage mutation', () => {
    const source = readFileSync(WORKBENCH_SEAL_SOURCE, 'utf8');
    const commitBody = functionBody(source, 'runCommitSealTransaction', { exported: false });
    const sealedIdx = commitBody.indexOf("if (stageRow.state === 'sealed')");
    const openIdx = commitBody.indexOf("if (stageRow.state !== 'open')");
    const insertIdx = commitBody.indexOf('.insert(librarySeal)');
    const replayReturn = commitBody.indexOf('return parseStageSealRef', sealedIdx);
    assert.ok(sealedIdx >= 0 && openIdx > sealedIdx, 'sealed branch present');
    assert.ok(replayReturn >= sealedIdx && replayReturn < openIdx, 'replay return in sealed branch');
    assert.ok(insertIdx > openIdx, 'insert only on open path');
    const stageSealedUpdate = commitBody.indexOf(".set({ state: 'sealed' })");
    assert.ok(stageSealedUpdate > openIdx, 'stage transition only on open path');
  });

  it('makeWorkbench exposes seal path without package index export', () => {
    const source = readFileSync(WORKBENCH_FACADE_SOURCE, 'utf8');
    assert.match(source, /export function makeWorkbench/);
    assert.match(source, /commitSeal: bind\(commitSeal\)/);
    assert.match(source, /verifySealBody: bind\(verifySealBody\)/);
    const indexSource = readFileSync(
      join(MODULE_DIR, '../src/server/index.ts'),
      'utf8',
    );
    assert.doesNotMatch(indexSource, /makeWorkbench/);
    assert.doesNotMatch(indexSource, /commitSeal/);
  });
});

describe('LIB-E1-12 boundary', () => {
  it('lost permit ACK and concurrent reservation remain deferred — not marked passed', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    assert.match(moduleSource, /LIB-E1-12/);
    assert.match(
      moduleSource,
      /lost permit ACK and concurrent reservation remain deferred/,
    );
    assert.doesNotMatch(moduleSource, /\bnative PASS\b/i);
    for (const scope of LIB_E12_DEFERRED_PROOF) {
      assert.match(moduleSource, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
  });

  it('revocation-during-I/O is deferred to LIB-E1-12, not passed in this contract', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    assert.match(moduleSource, /revocation-during-I\/O is deferred to LIB-E1-12/);
    assert.doesNotMatch(
      moduleSource,
      /revocation-during-I\/O[\s\S]{0,120}\bPASS\b/i,
    );
  });
});