import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  maximumRuleImportBytes,
  maximumRuleImportFileBytes,
  maximumStartImportBytes,
  maximumStartImportFileBytes,
  prepareRulePackageDirectory,
  prepareStartPackageDirectory,
} from '../dist/index.js';
import { readSourceFile } from '../dist/shared/source-files.js';

const maximumDescriptorBytes = 4 * 1024 * 1024;

async function withTempDir(run) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-content-packages-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function validRuleDescriptor(pages) {
  return {
    format: 'offscreen.rule-package-source.v1',
    ruleSetId: randomUUID(),
    authorOperationId: randomUUID(),
    title: 'Fixture rules',
    engine: { adapterId: 'offscreen-core', adapterVersion: 1 },
    license: {
      name: 'Test License',
      source: 'https://example.com/license',
      attribution: 'fixture',
    },
    pages,
  };
}

function validStartDescriptor(documents, startPackageId = randomUUID()) {
  return {
    format: 'offscreen.start-package-source.v1',
    startPackageId,
    authorOperationId: randomUUID(),
    title: 'Fixture start',
    worlds: [],
    rules: {
      ruleSetId: randomUUID(),
      rootHash: 'a'.repeat(64),
      revision: 1,
      engine: { adapterId: 'offscreen-core', adapterVersion: 1 },
    },
    documents,
  };
}

test('readSourceFile reads nested regular files with exact bytes', async (t) => {
  await withTempDir(async (root) => {
    const source = join(root, 'source');
    await mkdir(join(source, 'notes'), { recursive: true });
    await writeFile(join(source, 'notes', 'entry.md'), 'alpha-beta-gamma');
    const bytes = await readSourceFile(
      source,
      'notes/entry.md',
      1024,
    );
    assert.equal(bytes.toString('utf8'), 'alpha-beta-gamma');
  });
});

test('readSourceFile rejects traversal, symlinks, directories and byte limits', async () => {
  await withTempDir(async (root) => {
    const source = join(root, 'source');
    const outside = join(root, 'outside');
    await mkdir(source, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(join(source, 'inside.md'), 'inside');
    await writeFile(join(outside, 'outside.md'), 'outside');
    await writeFile(join(source, 'exact.bin'), Buffer.alloc(32, 0x61));

    await assert.rejects(
      readSourceFile(source, '../outside/outside.md', 1024),
      /path is invalid|escapes source directory/,
    );

    await symlink(join(outside, 'outside.md'), join(source, 'final-link.md'));
    await assert.rejects(
      readSourceFile(source, 'final-link.md', 1024),
      /rejects symbolic link/,
    );

    await mkdir(join(source, 'pages'), { recursive: true });
    await symlink(outside, join(source, 'escape'));
    await assert.rejects(
      readSourceFile(source, 'escape/outside.md', 1024),
      /rejects symbolic link/,
    );

    await symlink(join(source, 'inside.md'), join(source, 'pages', 'inner-link.md'));
    await assert.rejects(
      readSourceFile(source, 'pages/inner-link.md', 1024),
      /rejects symbolic link/,
    );

    await assert.rejects(
      readSourceFile(source, 'pages', 1024),
      /requires a regular file/,
    );

    const exact = await readSourceFile(source, 'exact.bin', 32);
    assert.equal(exact.length, 32);

    await assert.rejects(
      readSourceFile(source, 'exact.bin', 31),
      /exceeds byte limit/,
    );
  });
});

test('rule and start directory imports reject symlinked descriptors and escaped pages', async () => {
  await withTempDir(async (root) => {
    const outside = join(root, 'outside');
    const rules = join(root, 'rules');
    const start = join(root, 'start');
    await mkdir(outside, { recursive: true });
    await mkdir(rules, { recursive: true });
    await mkdir(start, { recursive: true });

    await writeFile(join(rules, 'RULES.md'), '# Rules\n\nOne die.');
    await writeFile(join(outside, 'leak.md'), '# Leak\n\nOutside text.');
    await symlink(outside, join(rules, 'pages'));
    await writeFile(
      join(rules, 'rule-package.json'),
      JSON.stringify(
        validRuleDescriptor([
          { path: 'RULES.md', topics: ['orientation'] },
          { path: 'pages/leak.md', topics: ['leak'] },
        ]),
      ),
    );
    await assert.rejects(
      prepareRulePackageDirectory(rules),
      /rejects symbolic link/,
    );

    await writeFile(join(start, 'START.md'), '# Start\n\nBegin.');
    await writeFile(join(outside, 'doc.md'), '# Doc\n\nOutside.');
    await symlink(outside, join(start, 'docs'));
    await writeFile(
      join(start, 'start-package.json'),
      JSON.stringify(
        validStartDescriptor([
          {
            path: 'START.md',
            kind: 'orientation',
            activation: 'initial-canon',
            authority: 'canon',
            visibility: 'player-known',
          },
          {
            path: 'docs/doc.md',
            kind: 'lore',
            activation: 'initial-canon',
            authority: 'canon',
            visibility: 'player-known',
          },
        ]),
      ),
    );
    await assert.rejects(
      prepareStartPackageDirectory(start),
      /rejects symbolic link/,
    );

    const descriptorTarget = join(outside, 'rule-package.json');
    await writeFile(
      descriptorTarget,
      JSON.stringify(
        validRuleDescriptor([{ path: 'RULES.md', topics: ['orientation'] }]),
      ),
    );
    await rm(join(rules, 'rule-package.json'));
    await symlink(descriptorTarget, join(rules, 'rule-package.json'));
    await assert.rejects(
      prepareRulePackageDirectory(rules),
      /rejects symbolic link/,
    );

    const startDescriptorTarget = join(outside, 'start-package.json');
    await writeFile(
      startDescriptorTarget,
      JSON.stringify(
        validStartDescriptor([
          {
            path: 'START.md',
            kind: 'orientation',
            activation: 'initial-canon',
            authority: 'canon',
            visibility: 'player-known',
          },
        ]),
      ),
    );
    await rm(join(start, 'start-package.json'));
    await symlink(startDescriptorTarget, join(start, 'start-package.json'));
    await assert.rejects(
      prepareStartPackageDirectory(start),
      /rejects symbolic link/,
    );
  });
});

test('rule and start directory imports reject aggregate, oversized and invalid descriptor bytes', async () => {
  await withTempDir(async (root) => {
    const rules = join(root, 'rules-aggregate');
    await mkdir(rules, { recursive: true });
    const chunk = 'x'.repeat(maximumRuleImportFileBytes);
    const pagePaths = [{ path: 'RULES.md', topics: ['bulk'] }];
    await writeFile(join(rules, 'RULES.md'), '# Rules\n\n');
    let listedBytes = Buffer.byteLength('# Rules\n\n', 'utf8');
    for (let index = 0; listedBytes <= maximumRuleImportBytes; index += 1) {
      const path = `bulk/page-${index}.md`;
      pagePaths.push({ path, topics: ['bulk'] });
      await mkdir(join(rules, 'bulk'), { recursive: true });
      await writeFile(join(rules, ...path.split('/')), chunk);
      listedBytes += Buffer.byteLength(chunk, 'utf8');
    }
    await writeFile(
      join(rules, 'rule-package.json'),
      JSON.stringify(validRuleDescriptor(pagePaths)),
    );
    await assert.rejects(
      prepareRulePackageDirectory(rules),
      // The bounded reader refuses the page that would cross the aggregate.
      /exceeds byte limit: bulk\/page-15\.md/,
    );

    const start = join(root, 'start-aggregate');
    await mkdir(start, { recursive: true });
    const documents = [
      {
        path: 'START.md',
        kind: 'orientation',
        activation: 'initial-canon',
        authority: 'canon',
        visibility: 'player-known',
      },
    ];
    await writeFile(join(start, 'START.md'), '# Start\n\n');
    let startBytes = Buffer.byteLength('# Start\n\n', 'utf8');
    for (let index = 0; startBytes <= maximumStartImportBytes; index += 1) {
      const path = `bulk/doc-${index}.md`;
      documents.push({
        path,
        kind: 'lore',
        activation: 'initial-canon',
        authority: 'canon',
        visibility: 'player-known',
      });
      await mkdir(join(start, 'bulk'), { recursive: true });
      await writeFile(join(start, ...path.split('/')), chunk);
      startBytes += Buffer.byteLength(chunk, 'utf8');
    }
    await writeFile(
      join(start, 'start-package.json'),
      JSON.stringify(validStartDescriptor(documents)),
    );
    await assert.rejects(
      prepareStartPackageDirectory(start),
      /exceeds byte limit: bulk\/doc-15\.md/,
    );

    const oversizedRules = join(root, 'rules-oversized-descriptor');
    await mkdir(oversizedRules, { recursive: true });
    await writeFile(join(oversizedRules, 'RULES.md'), '# Rules\n\n');
    await writeFile(
      join(oversizedRules, 'rule-package.json'),
      'a'.repeat(maximumDescriptorBytes + 1),
    );
    await assert.rejects(
      prepareRulePackageDirectory(oversizedRules),
      /exceeds byte limit/,
    );

    const invalidUtf8Rules = join(root, 'rules-invalid-utf8');
    await mkdir(invalidUtf8Rules, { recursive: true });
    await writeFile(join(invalidUtf8Rules, 'RULES.md'), '# Rules\n\n');
    await writeFile(
      join(invalidUtf8Rules, 'rule-package.json'),
      Buffer.from([0xff, 0xfe, 0x7b, 0x22, 0x61, 0x22, 0x3a, 0x31, 0x7d]),
    );
    await assert.rejects(
      prepareRulePackageDirectory(invalidUtf8Rules),
      /invalid|UTF|decode/i,
    );

    const oversizedStart = join(root, 'start-oversized-descriptor');
    await mkdir(oversizedStart, { recursive: true });
    await writeFile(join(oversizedStart, 'START.md'), '# Start\n\n');
    await writeFile(
      join(oversizedStart, 'start-package.json'),
      'b'.repeat(maximumDescriptorBytes + 1),
    );
    await assert.rejects(
      prepareStartPackageDirectory(oversizedStart),
      /exceeds byte limit/,
    );
  });
});