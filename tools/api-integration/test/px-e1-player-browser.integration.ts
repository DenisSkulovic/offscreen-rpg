/**
 * PX-E1-10 T01 joint proof A1-A3 (JOINT-PROOF.md section A). Owner-operated only:
 * runs solely with OFFSCREEN_PX_E1_DISPOSABLE=1; otherwise reported as a skip, never a pass.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { createScriptedOpenings } from '@offscreen/story-engine/generations';
import { scriptedOpeningPresentation } from '@offscreen/story-engine/generations';
import { latestOpeningSchema } from '@offscreen/story-interface/openings';
import { storySnapshotSchema } from '@offscreen/story-interface/stories';
import {
  canonicalStoryLaunchRequestJson,
  storyLaunchRequestSchema,
  storyLaunchStatusSchema,
} from '@offscreen/story-interface/story-launch';
import { withBrowserSession } from './helpers/browser-session.js';
import {
  classifyApiRequest,
  PX_WEB_ORIGIN,
  v1,
  withPxHost,
  type PxHost,
} from './helpers/px-e1-host.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;

const enabled = process.env['OFFSCREEN_PX_E1_DISPOSABLE'] === '1';
const GUARD_REASON = 'legacy_opening_prompt_unsupported';
const scriptedTitle = scriptedOpeningPresentation.content.title;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

async function rows(host: PxHost, sql: string, params: unknown[] = []) {
  const result = (await host.database.db.$client.query(sql, params)) as {
    rows: Record<string, unknown>[];
  };
  return result.rows;
}

/** Browser-side observer over every page of a context; counts classes only. */
function observeBrowser(context: BrowserContext) {
  let counts = new Map<string, number>();
  context.on('request', (request) => {
    const url = new URL(request.url());
    const method = request.method();
    let cls = classifyApiRequest(method, request.url());
    if (cls === null) {
      if (new RegExp(`^/play/${UUID}$`, 'i').test(url.pathname)) cls = 'play';
      else if (/^\/play(\/|$)/.test(url.pathname)) cls = 'unexpected_play';
      else if (new RegExp(`^/stories/${UUID}(/|$)`, 'i').test(url.pathname))
        cls = 'story_route';
      else if (/^\/stories\/(new|launch)$/.test(url.pathname)) cls = 'route_known';
      else if (/^\/(stories|drafts)\//.test(url.pathname))
        cls = 'unexpected_story_route';
      else return;
      if (method !== 'GET') cls = `write:${method}:${cls}`;
    }
    if (url.searchParams.has('_rsc')) cls = `${cls}:rsc`;
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  });
  return {
    reset: () => {
      counts = new Map();
    },
    snapshot: () => Object.fromEntries(counts),
    count: (p: (c: string) => boolean) =>
      [...counts].reduce((n, [k, v]) => (p(k) ? n + v : n), 0),
  };
}

const isDetail = (c: string) =>
  /detail_|^play|^story_route|^write:/.test(c) || c.includes(':write:');

/** Known list/account/session/catalogue/launch classes; anything else fails closed. */
const KNOWN_WINDOW_CLASS =
  /^((v1|legacy):(background|session_renew|list_(stories|drafts)_(initial|cursor)|catalogue|launch)|route_known(:rsc)?)$/;

/** Fail closed: every observed class must be known or explicitly extra-allowed. */
function assertClosedWindow(
  who: string,
  snapshot: Record<string, number>,
  extra?: RegExp,
) {
  const unknown = Object.keys(snapshot).filter(
    (c) => !KNOWN_WINDOW_CLASS.test(c) && !(extra?.test(c) ?? false),
  );
  assert.deepEqual(
    unknown,
    [],
    `${who} observed unexpected request classes: ${unknown.join(', ')}`,
  );
}

function launchBody(operationId: string, prompt: string) {
  return { operationId, source: { kind: 'prompt', prompt } };
}

async function startScriptedStory(host: PxHost, label: string) {
  const { cookie, tag } = host.a;
  const draftId = randomUUID();
  const openingId = randomUUID();
  const storyId = randomUUID();
  const saved = await v1('PUT', `/api/web/v1/drafts/${draftId}`, {
    cookie,
    tag,
    body: {
      expectedRevision: 0,
      storyteller: null,
      openingContentId: null,
      characterName: '',
      title: label,
      premise: 'fixture',
      storytellingDirection: '',
    },
  });
  assert.equal(saved.status, 200, 'owned draft saved');
  const requested = await v1(
    'PUT',
    `/api/web/v1/drafts/${draftId}/openings/${openingId}`,
    { cookie, tag, body: { expectedRevision: 1 } },
  );
  assert.equal(requested.status, 202, 'scripted opening admitted');
  await createScriptedOpenings(host.database).complete(openingId);
  const latest = await v1(
    'GET',
    `/api/web/v1/drafts/${draftId}/openings/latest`,
    { cookie, tag },
  );
  assert.equal(latest.status, 200);
  const preview = latestOpeningSchema.parse(latest.json).preview;
  assert.equal(preview?.id, openingId);
  assert.equal(preview?.state, 'succeeded');
  const started = await v1('PUT', `/api/web/v1/stories/${storyId}/start`, {
    cookie,
    tag,
    body: { candidateId: openingId, expectedDraftRevision: 1 },
  });
  assert.equal(started.status, 200, 'story started');
  const snapshot = storySnapshotSchema.parse(started.json);
  assert.equal(snapshot.id, storyId);
  assert.equal(snapshot.canRespond, true);
  assert.equal(snapshot.current.content.title, scriptedTitle);
  return { storyId, draftId };
}

/** A1: B real launch through the browser; returns the ready operation for A2. */
async function proveA1(host: PxHost) {
  await host.seedLaunchGrantForB();
  const prompt = `PX ready prompt ${randomUUID().slice(0, 8)}`;
  const pointerKey = `offscreen:story-launch-pointer:v1:${host.b.id}`;
  host.observer.reset();
  const out: { operationId: string; storyId: string } = {
    operationId: '',
    storyId: '',
  };
  await withBrowserSession(
    PX_WEB_ORIGIN,
    host.b.cookie,
    async ({ context }) => {
      const browserPuts: string[] = [];
      let putBody: string | null = null;
      context.on('request', (request) => {
        const url = new URL(request.url());
        if (
          request.method() === 'PUT' &&
          /^\/api\/web\/v1\/stories\/launch\/[^/]+$/.test(url.pathname)
        ) {
          browserPuts.push(url.pathname);
          putBody = request.postData();
        }
      });
      const page = await context.newPage();
      await page.goto(`${PX_WEB_ORIGIN}/stories/new`);
      await page.locator('#story-prompt').fill(prompt);
      const putResponse = page.waitForResponse(
        (r) =>
          r.request().method() === 'PUT' &&
          /\/api\/web\/v1\/stories\/launch\//.test(r.url()),
        { timeout: 60_000 },
      );
      await page.getByRole('button', { name: 'Create story' }).click();
      const response = await putResponse;
      assert.equal(response.status(), 200, 'real launch PUT status');
      assert.equal(
        response.headers()['x-offscreen-web-protocol'],
        '1',
        'real launch PUT carries the protocol marker',
      );
      const operationId =
        new URL(response.url()).pathname.split('/').pop() ?? '';
      const status = storyLaunchStatusSchema.parse(await response.json());
      assert.equal(status.state, 'ready');
      assert.equal(status.operationId, operationId);
      assert.equal(status.sceneSequence, 1);
      const link = page.getByRole('link', { name: 'Open first scene' });
      await link.waitFor({ timeout: 30_000 });
      out.operationId = operationId;
      out.storyId = status.storyId;

      // Exact canonical request digest over the real PUT body (same canonical
      // JSON + SHA-256 as hashStoryLaunchRequest in the web intent store).
      assert.ok(putBody, 'launch PUT body captured');
      const sentRequest = storyLaunchRequestSchema.parse(
        JSON.parse(putBody as string),
      );
      assert.equal(sentRequest.operationId, operationId);
      assert.equal(
        sentRequest.source.kind === 'prompt' &&
          sentRequest.source.prompt === prompt,
        true,
        'PUT body carries the entered prompt',
      );
      const expectedHash = createHash('sha256')
        .update(canonicalStoryLaunchRequestJson(sentRequest))
        .digest('hex');
      assert.equal(
        status.requestHash === expectedHash,
        true,
        'status requestHash is the canonical request digest',
      );

      // Real guarded GET returns the same status.
      const got = await v1('GET', `/api/web/v1/stories/launch/${operationId}`, {
        cookie: host.b.cookie,
        tag: host.b.tag,
      });
      assert.equal(got.status, 200);
      assert.deepEqual(storyLaunchStatusSchema.parse(got.json), status);

      // Durable row + story + stored passage equals the original prompt.
      const launchRows = await rows(
        host,
        'SELECT request_hash FROM story_launch WHERE owner_id = $1 AND operation_id = $2',
        [host.b.id, operationId],
      );
      assert.equal(launchRows.length, 1, 'one launch row');
      assert.equal(launchRows[0]?.['request_hash'], status.requestHash);
      const stories = await rows(
        host,
        'SELECT id FROM story WHERE owner_id = $1',
        [host.b.id],
      );
      assert.equal(stories.length, 1, 'one durable story');
      assert.equal(stories[0]?.['id'], status.storyId);
      const passages = await rows(
        host,
        'SELECT content_document_hash FROM story_passage WHERE story_id = $1 AND sequence = 1',
        [status.storyId],
      );
      const hash = passages[0]?.['content_document_hash'];
      assert.equal(typeof hash, 'string');
      const stored = await host.storage.readSourcePassage(hash as string);
      assert.equal(stored.content.paragraphs[0], prompt);

      // Ready does not auto-navigate; pointer exists and carries this operation.
      await delay(1_500);
      assert.ok(new URL(page.url()).pathname.endsWith('/stories/new'));
      const readPointer = (p: Page) =>
        p.evaluate(
          (key: string) => window.sessionStorage.getItem(key) as string | null,
          pointerKey,
        );
      const raw = await readPointer(page);
      assert.ok(raw, 'launch pointer present');
      const pointer = JSON.parse(raw) as Record<string, unknown>;
      assert.equal(pointer['operationId'], operationId);
      assert.equal(pointer['viewerId'], host.b.id);
      assert.equal(pointer['version'], 1);
      assert.equal(
        pointer['requestHash'] === expectedHash,
        true,
        'sessionStorage pointer carries the exact canonical request hash',
      );

      // Modifier click opens a new tab and does not consume the pointer.
      const [popup] = await Promise.all([
        context.waitForEvent('page', { timeout: 15_000 }),
        link.click({ modifiers: ['Control'] }),
      ]);
      await popup.waitForURL(`**/play/${status.storyId}`, { timeout: 30_000 });
      assert.equal(
        new URL(popup.url()).pathname,
        `/play/${status.storyId}`,
        'modifier click destination is the story route',
      );
      await popup.close();
      assert.equal(
        await readPointer(page),
        raw,
        'pointer survives modifier click',
      );
      assert.ok(new URL(page.url()).pathname.endsWith('/stories/new'));

      assert.equal(
        await link.getAttribute('href'),
        `/play/${status.storyId}`,
        'ready link href is the exact story route',
      );
      // Ordinary same-tab Open navigates and removes the pointer only there.
      await Promise.all([
        page.waitForURL(`**/play/${status.storyId}`, { timeout: 30_000 }),
        link.click(),
      ]);
      assert.equal(await readPointer(page), null, 'pointer removed on open');

      // Revisit creation: no automatic second PUT.
      await page.goto(`${PX_WEB_ORIGIN}/stories/new`);
      await delay(1_500);
      assert.equal(
        browserPuts.length,
        1,
        'browser issued exactly one launch PUT',
      );
      assert.equal(
        host.observer.count((c) => c === 'v1:write:PUT:launch'),
        1,
        'server saw exactly one launch PUT',
      );
      const after = await rows(
        host,
        'SELECT id FROM story WHERE owner_id = $1',
        [host.b.id],
      );
      assert.equal(after.length, 1, 'still one durable story');
    },
  );
  return out;
}

/** A2: public guarded refusal matrix using real HTTP. */
async function proveA2(host: PxHost, ready: { operationId: string }) {
  const { b, a } = host;
  const long = 'x'.repeat(24000);
  const base = { cookie: b.cookie, tag: b.tag };
  const expectGuard = (r: Awaited<ReturnType<typeof v1>>) => {
    assert.equal(r.status, 400);
    assert.ok(r.marked, 'protocol marker 1');
    assert.equal(r.tag, b.tag, 'same owner tag');
    assert.deepEqual(r.json, { code: 'invalid', reason: GUARD_REASON });
  };
  const freshIds: string[] = [];
  const fresh = randomUUID();
  freshIds.push(fresh);
  expectGuard(
    await v1('PUT', `/api/web/v1/stories/launch/${fresh}`, {
      ...base,
      body: launchBody(fresh, long),
    }),
  );
  const customized = randomUUID();
  freshIds.push(customized);
  expectGuard(
    await v1('PUT', `/api/web/v1/stories/launch/${customized}`, {
      ...base,
      body: {
        operationId: customized,
        source: {
          kind: 'preset',
          presetId: 'px-preset',
          presetRootHash: createHash('sha256').update('px').digest('hex'),
          customPrompt: long,
        },
      },
    }),
  );
  const missing = await v1('GET', `/api/web/v1/stories/launch/${fresh}`, base);
  assert.equal(missing.status, 404);
  assert.ok(missing.marked);

  const readyUrl = `/api/web/v1/stories/launch/${ready.operationId}`;
  const before = await v1('GET', readyUrl, base);
  assert.equal(before.status, 200);
  expectGuard(
    await v1('PUT', readyUrl, {
      ...base,
      body: launchBody(ready.operationId, long),
    }),
  );
  const afterGet = await v1('GET', readyUrl, base);
  assert.deepEqual(afterGet.json, before.json, 'ready snapshot unchanged');

  const tooLong = randomUUID();
  freshIds.push(tooLong);
  const parser = await v1('PUT', `/api/web/v1/stories/launch/${tooLong}`, {
    ...base,
    body: launchBody(tooLong, 'x'.repeat(24001)),
  });
  assert.equal(parser.status, 409);
  assert.ok(!parser.text.includes(GUARD_REASON));
  const urlId = randomUUID();
  const bodyId = randomUUID();
  freshIds.push(urlId, bodyId);
  const mismatch = await v1('PUT', `/api/web/v1/stories/launch/${urlId}`, {
    ...base,
    body: launchBody(bodyId, 'short'),
  });
  assert.equal(mismatch.status, 409);
  for (const r of [parser, mismatch]) {
    assert.ok(r.marked, 'protocol marker 1');
    assert.equal(r.tag, b.tag, 'same owner tag');
    assert.deepEqual(r.json, { code: 'conflict' });
  }

  // Wrong owner never observes B's receipt.
  const aBase = { cookie: a.cookie, tag: a.tag };
  const aGet = await v1('GET', readyUrl, aBase);
  assert.equal(aGet.status, 404);
  assert.ok(aGet.marked);
  const aPut = await v1('PUT', readyUrl, {
    ...aBase,
    body: launchBody(ready.operationId, long),
  });
  assert.equal(aPut.status, 404);
  assert.ok(!aPut.text.includes(GUARD_REASON));
  const mixed = await v1('GET', readyUrl, { cookie: a.cookie, tag: b.tag });
  assert.equal(mixed.status, 409, 'A cookie with B tag is owner-changed');
  assert.deepEqual(mixed.json, { code: 'web_owner_changed' });
  assert.equal(mixed.tag, null, 'no replacement owner tag');
  assert.ok(!mixed.text.includes(GUARD_REASON));
  assert.ok(!mixed.text.includes(ready.operationId));

  const leaked = await rows(
    host,
    'SELECT 1 FROM story_launch WHERE operation_id = ANY($1::uuid[])',
    [freshIds],
  );
  assert.equal(leaked.length, 0, 'no rejected-operation rows');
}

/** A3: zero-detail fanout over 150 rows plus positive control. */
async function proveA3(host: PxHost, t: TestContext) {
  const titles = await host.seedInlineListRowsForA();
  assert.equal(titles.length, 149);
  const scripted = await startScriptedStory(host, 'PX real scripted story');
  const total = await rows(
    host,
    'SELECT count(*)::int AS n FROM story WHERE owner_id = $1',
    [host.a.id],
  );
  assert.equal(total[0]?.['n'], 150);

  await withBrowserSession(
    PX_WEB_ORIGIN,
    host.a.cookie,
    async ({ context }) => {
      const browser = observeBrowser(context);
      const page = await context.newPage();
      const playLinks = page.locator(`a[href^="/play/"]`);
      const uniqueHrefs = async () =>
        new Set(
          await playLinks.evaluateAll((els) =>
            els.map((e: any) => e.getAttribute('href')),
          ),
        ).size;

      host.observer.reset();
      browser.reset();
      await page.goto(`${PX_WEB_ORIGIN}/stories`);
      // /stories renders Home; observers stay running across the Home visit.
      await page
        .getByRole('heading', { name: 'Home', level: 1 })
        .waitFor({ timeout: 30_000 });
      const choose = page.getByRole('link', { name: 'Choose', exact: true });
      assert.equal(await choose.getAttribute('href'), '#my-stories');
      await choose.click();
      await page
        .getByRole('heading', { name: 'My stories', level: 1 })
        .waitFor({ timeout: 30_000 });
      // Explicit Choose moves focus to the collection heading (after the browser's
      // own fragment-navigation focus steps).
      await page.waitForFunction(
        () =>
          window.document.activeElement?.id === 'psl-collection-heading',
        undefined,
        { timeout: 5_000 },
      );
      await playLinks.first().waitFor({ timeout: 30_000 });
      const expected = [20, 40, 60, 80, 100, 120, 140, 150];
      assert.equal(await uniqueHrefs(), expected[0]);
      const older = page.getByRole('button', { name: 'Older stories' });
      for (const want of expected.slice(1)) {
        await older.click();
        const deadline = Date.now() + 30_000;
        while ((await uniqueHrefs()) < want) {
          assert.ok(Date.now() < deadline, `page growing to ${want}`);
          await delay(100);
        }
        assert.equal(await uniqueHrefs(), want);
      }
      assert.equal(await older.count(), 0, 'no further pages');
      assert.equal(
        host.observer.count(
          (c) =>
            c === 'v1:list_stories_cursor' ||
            c === 'legacy:list_stories_cursor',
        ),
        7,
        'server saw exactly seven cursor list requests',
      );
      assert.ok(
        host.observer.count((c) => c.endsWith(':list_stories_initial')) >= 1,
        'SSR initial story list observed',
      );
      assert.ok(
        host.observer.count((c) => c.endsWith(':list_drafts_initial')) >= 1,
        'SSR initial draft list observed',
      );
      assert.equal(
        browser.count((c) => c.endsWith(':list_stories_cursor')),
        7,
        'browser saw seven cursor list requests',
      );

      // Scroll, hover and focus every loaded row link, then wait a bounded window.
      const links = page.locator(
        'main a[href^="/play/"], main a[href^="/stories/"]',
      );
      const linkCount = await links.count();
      for (let i = 0; i < linkCount; i++) {
        const link = links.nth(i);
        await link.scrollIntoViewIfNeeded();
        await link.hover();
        await link.focus();
      }
      await delay(2_000);
      assertClosedWindow('server observer', host.observer.snapshot());
      assertClosedWindow('browser observer', browser.snapshot());
      const serverDetail = host.observer.count(isDetail);
      const browserDetail = browser.count(isDetail);
      assert.equal(
        serverDetail,
        0,
        `zero server detail requests (observed ${JSON.stringify(host.observer.snapshot())})`,
      );
      assert.equal(
        browserDetail,
        0,
        `zero browser detail/RSC requests (observed ${JSON.stringify(browser.snapshot())})`,
      );

      // Positive control: deliberate Open of the real scripted story.
      host.observer.reset();
      browser.reset();
      const open = page
        .getByRole('link', { name: `Open ${scriptedTitle}` })
        .and(page.locator(`a[href="/play/${scripted.storyId}"]`));
      await open.first().scrollIntoViewIfNeeded();
      await Promise.all([
        page.waitForURL(`**/play/${scripted.storyId}`, { timeout: 30_000 }),
        open.first().click(),
      ]);
      await page
        .getByRole('heading', { name: scriptedTitle, level: 1 })
        .waitFor({ timeout: 30_000 });
      assert.ok(
        browser.count((c) => c.startsWith('play')) >= 1,
        'browser observer saw /play',
      );
      assert.ok(
        host.observer.count((c) => c.includes('detail_stories')) >= 1,
        'server observer saw story detail after deliberate Open',
      );

      const openExtra = /^(v1|legacy):detail_stories$|^play(:rsc)?$/;
      assertClosedWindow('server observer (Open)', host.observer.snapshot(), openExtra);
      assertClosedWindow('browser observer (Open)', browser.snapshot(), openExtra);
      // Direct API control (additional only).
      const mark = host.observer.count((c) => c.includes('detail_stories'));
      const direct = await v1(
        'GET',
        `/api/web/v1/stories/${scripted.storyId}`,
        {
          cookie: host.a.cookie,
          tag: host.a.tag,
        },
      );
      assert.equal(direct.status, 200);
      assert.equal(
        host.observer.count((c) => c.includes('detail_stories')),
        mark + 1,
      );

      // A error -> B: missing owned UUID, then valid story under the same owner.
      const missingId = randomUUID();
      const missingNav = await page.goto(`${PX_WEB_ORIGIN}/play/${missingId}`);
      assert.ok(missingNav, 'missing-story navigation returned a response');
      // notFound() may stream 200 or return 404; record the actual status.
      t.diagnostic(`missing-story /play route HTTP status ${missingNav.status()}`);
      assert.ok(missingNav.status() < 500, 'missing story is not a server error');
      await page
        .getByRole('heading', { name: 'This story is unavailable', level: 1 })
        .waitFor({ timeout: 30_000 });
      assert.equal(
        await page.getByRole('alert').filter({
          hasText:
            'It may not exist, or you may not have access. This is not a temporary outage.',
        }).count(),
        1,
        'not-found recovery alert text',
      );
      assert.equal(
        await page
          .getByRole('link', { name: 'Back to stories' })
          .getAttribute('href'),
        '/stories',
      );
      assert.equal(
        await page
          .getByRole('heading', { name: scriptedTitle, level: 1 })
          .count(),
        0,
      );
      const missingApi = await v1(
        'GET',
        `/api/web/v1/stories/${missingId}`,
        { cookie: host.a.cookie, tag: host.a.tag },
      );
      assert.equal(missingApi.status, 404, 'guarded API 404 for missing story');
      assert.ok(missingApi.marked, 'guarded 404 carries the protocol marker');
      await page.goto(`${PX_WEB_ORIGIN}/play/${scripted.storyId}`);
      await page
        .getByRole('heading', { name: scriptedTitle, level: 1 })
        .waitFor({ timeout: 30_000 });

      // Journal / Now explicit switches, focus, inert panels, back/forward.
      // React's streamed-Suspense staging container (#S:0) may linger as a hidden
      // duplicate subtree; the live reader is the one outside it.
      const live = ':not([id="S:0"] *)';
      const journalPanel = page.locator(`#story-journal${live}`);
      const nowPanel = page.locator(`#story-frame-now${live}`);
      const activeId = () =>
        page.evaluate(() => window.document.activeElement?.id ?? '');
      const journalCount = await journalPanel.count();
      const rawJournalCount = await page.locator('#story-journal').count();
      if (rawJournalCount !== 1) {
        const dump = await page.evaluate(() =>
          [...window.document.querySelectorAll('#story-journal')].map((e) => {
            const chain: string[] = [];
            for (let n: any = e; n && chain.length < 8; n = n.parentElement)
              chain.push(`${n.tagName}${n.id ? '#' + n.id : ''}.${String(n.className).slice(0, 40)}`);
            return { hidden: (e as any).hidden, inert: (e as any).inert, chain };
          }),
        );
        t.diagnostic(`duplicate #story-journal: ${JSON.stringify(dump)}`);
      }
      assert.equal(journalCount, 1, 'exactly one Journal panel in the reader');
      await page.evaluate(() => {
        const w: any = window;
        w.__fl = [];
        const rec = (k: string) => (e: any) =>
          w.__fl.push(`${Math.round(performance.now())} ${k} ${e.target?.tagName ?? ''}#${e.target?.id ?? ''}`);
        w.document.addEventListener('focusin', rec('in'), true);
        w.document.addEventListener('focusout', rec('out'), true);
        w.addEventListener('hashchange', rec('hash'));
      });
      await page.getByRole('link', { name: 'Journal', exact: true }).click();
      await page.waitForURL('**#story-journal');
      await journalPanel.waitFor({ state: 'visible' });
      assert.equal(
        await nowPanel.isHidden(),
        true,
        'Now hidden in Journal mode',
      );
      assert.equal(
        await nowPanel.evaluate((e: any) => e.inert),
        true,
        'Now inert',
      );
      // Focus is applied in a passive effect after the panel un-hides; poll briefly.
      const focusDeadline = Date.now() + 5_000;
      while (
        (await activeId()) !== 'story-journal-heading' &&
        Date.now() < focusDeadline
      ) {
        await delay(50);
      }
      if ((await activeId()) !== 'story-journal-heading') {
        const diag = await page.evaluate(() => {
          const d = window.document;
          const a: any = d.activeElement;
          const heads = [...d.querySelectorAll('#story-journal-heading')].map((h: any) => ({
            inStaging: Boolean(h.closest('[id="S:0"]')),
            connected: h.isConnected,
            tabindex: h.getAttribute('tabindex'),
            panelHidden: h.closest('section')?.hidden,
            panelInert: h.closest('section')?.inert,
          }));
          return {
            active: a ? `${a.tagName}#${a.id}.${String(a.className).slice(0, 30)}` : null,
            heads,
            hash: window.location.hash,
            log: (window as any).__fl,
          };
        });
        t.diagnostic(`journal focus diagnosis: ${JSON.stringify(diag)}`);
      }
      assert.equal(
        await activeId(),
        'story-journal-heading',
        'explicit switch focuses Journal heading',
      );
      await page.getByRole('link', { name: 'Now', exact: true }).click();
      await page.waitForURL('**#story-frame-now');
      await nowPanel.waitFor({ state: 'visible' });
      await page.waitForFunction(
        () => {
          const active = window.document.activeElement;
          return Boolean(
            active?.matches('#story-frame-now h1') &&
              !active.closest('[id="S:0"]'),
          );
        },
        undefined,
        { timeout: 5_000 },
      );
      assert.equal(
        await journalPanel.isHidden(),
        true,
        'Journal hidden in Now mode',
      );
      assert.equal(
        await journalPanel.evaluate((e: any) => e.inert),
        true,
        'Journal inert',
      );
      await page.goBack();
      await page.waitForURL('**#story-journal');
      await journalPanel.waitFor({ state: 'visible' });
      assert.notEqual(
        await activeId(),
        'story-journal-heading',
        'back does not steal focus',
      );
      await page.goForward();
      await page.waitForURL('**#story-frame-now');
      await nowPanel.waitFor({ state: 'visible' });

      // Direct My Stories hash: library renders without detail reads.
      host.observer.reset();
      await page.goto(`${PX_WEB_ORIGIN}/stories#my-stories`);
      await page
        .locator('a[href^="/play/"]')
        .first()
        .waitFor({ timeout: 30_000 });
      assert.equal(new URL(page.url()).hash, '#my-stories');
      assert.equal(
        host.observer.count(isDetail),
        0,
        'direct hash issues no detail read',
      );
      await page.goto(`${PX_WEB_ORIGIN}/play/${scripted.storyId}`);
      await page.getByRole('link', { name: 'My Stories' }).click();
      await page.waitForURL('**/stories#my-stories');

      // Back/forward over the recorded entries: [/stories#my-stories (direct),
      // /play/<id>, /stories#my-stories (link click)].
      const historyPaths = (): string => {
        const u = new URL(page.url());
        return `${u.pathname}${u.hash}`;
      };
      assert.equal(historyPaths(), '/stories#my-stories');
      await page.goBack();
      await page.waitForURL(`**/play/${scripted.storyId}`);
      assert.equal(historyPaths(), `/play/${scripted.storyId}`);
      await page.goForward();
      await page.waitForURL('**/stories#my-stories');
      assert.equal(historyPaths(), '/stories#my-stories');

      // Legacy routes reachable (draft detail, story preview).
      const draft = await page.goto(
        `${PX_WEB_ORIGIN}/stories/${scripted.draftId}`,
      );
      assert.equal(draft?.status(), 200, 'legacy draft route renders');
      await page
        .getByRole('heading', { name: 'Imagine a life worth entering.', level: 1 })
        .waitFor({ timeout: 30_000 });
      // Legacy preview is keyed by the draft id, not the story id.
      const preview = await page.goto(
        `${PX_WEB_ORIGIN}/stories/${scripted.draftId}/preview`,
      );
      assert.equal(preview?.status(), 200, 'owned draft preview renders');
      await page
        .getByRole('heading', { name: 'PX real scripted story', level: 1 })
        .waitFor({ timeout: 30_000 });
      const brand = page.getByText('Offscreen RPG · Your opening');
      const brandAll = await brand.count();
      // Hidden streamed-Suspense staging (#S:0) may duplicate text; count what a reader sees.
      assert.equal(
        await brand.locator('visible=true').count(),
        1,
        `preview brand text (all ${brandAll})`,
      );

      // Public demo unchanged and without private chrome (cookie-less context).
      const anonymous = await context.browser()!.newContext();
      try {
        const demoPage = await anonymous.newPage();
        const demo = await demoPage.goto(`${PX_WEB_ORIGIN}/demo`);
        assert.equal(demo?.status(), 200);
        assert.equal(
          await demoPage.getByRole('button', { name: /sign out/i }).count(),
          0,
        );
      } finally {
        await anonymous.close();
      }
    },
  );
}

test(
  'PX-E1-10 T01: built player browser joint proof (A1-A3)',
  {
    timeout: 900_000,
    skip: enabled
      ? false
      : 'NOT RUN: OFFSCREEN_PX_E1_DISPOSABLE=1 not set (owner-operated disposable proof; skip is not PASS)',
  },
  async (t) => {
    await withPxHost(async (host) => {
      const ready = await proveA1(host);
      await proveA2(host, ready);
      await proveA3(host, t);
    });
  },
);

// ---------------------------------------------------------------- B (10/T02)
// Rendered PlayerStoryFrame fixtures from a built, owner-served Storybook on
// 127.0.0.1:6006. No DB or app host. axe-core runs from the installed apps/web bundle.

const STORYBOOK = 'http://127.0.0.1:6006';
const FIXTURES = [
  'no-direction',
  'published-subset',
  'rich-v-1',
  'long-reader',
  'arrival-dynamic',
] as const;
const VIEWPORTS = [320, 375, 768, 1440] as const;

/** In-page measurement; runs in the browser, returns plain data only. */
function measureInPage(): any {
  const doc = window.document;
  const parse = (c: string): any[] => {
    const m: any = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 0];
    const p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number) as any[];
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = (r: number, g: number, b: number) => {
    const f = (v: number) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const background = (el: any) => {
    // Composite ancestors' backgrounds over an opaque white fallback.
    const layers: any[] = [];
    for (let n = el; n; n = n.parentElement) {
      const c = parse(window.getComputedStyle(n).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let base: any[] = [255, 255, 255];
    for (const c of layers.reverse()) {
      base = [0, 1, 2].map((i) => c[i] * c[3] + base[i] * (1 - c[3]));
    }
    return base;
  };
  const ratio = (fg: any[], bg: any[]) => {
    const a = lum(fg[0], fg[1], fg[2]);
    const b = lum(bg[0], bg[1], bg[2]);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const text = (sel: string) => {
    const el = doc.querySelector(sel);
    if (!el) return null;
    const bg: any[] = background(el);
    const fg = parse(window.getComputedStyle(el).color);
    const blended = [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
    return ratio(blended, bg);
  };
  const root = doc.documentElement;
  const durations = Array.from(doc.querySelectorAll('*')).map((e: any) => {
    const s = window.getComputedStyle(e);
    return Math.max(
      ...String(s.animationDuration)
        .split(',')
        .map((v: string) => parseFloat(v) * (v.includes('ms') ? 0.001 : 1)),
      ...String(s.transitionDuration)
        .split(',')
        .map((v: string) => parseFloat(v) * (v.includes('ms') ? 0.001 : 1)),
    );
  });
  return {
    overflowX: root.scrollWidth - window.innerWidth,
    now: text('#story-frame-now p'),
    nav: text('.player-story-frame__nav a'),
    choice: text('#story-frame-now button'),
    maxDurationSeconds: Math.max(0, ...durations),
    choiceButtons: doc.querySelectorAll('#story-frame-now button').length,
    navLinks: doc.querySelectorAll('.player-story-frame__nav a').length,
    paragraphs: doc.querySelectorAll('#story-frame-now p').length,
    journalHidden: doc.querySelector('#story-journal')?.hidden === true,
    journalInert: doc.querySelector('#story-journal')?.inert === true,
    errorDisplay: doc.body.classList.contains('sb-show-errordisplay'),
  };
}

/** In-page: composited focus-indicator contrast for the focused element. Self-contained. */
function focusIndicatorInPage(): any {
  const doc = window.document;
  const el: any = doc.activeElement;
  if (!el || el === doc.body) return null;
  const parse = (c: string): number[] => {
    const m: any = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 0];
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = (c: number[]) => {
    const f = (v: number) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
  };
  const ratio = (a: number[], b: number[]) => {
    const x = lum(a);
    const y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const over = (fg: number[], bg: number[]) =>
    [0, 1, 2].map((i) => fg[i]! * fg[3]! + bg[i]! * (1 - fg[3]!));
  const surfaceOf = (start: any): number[] => {
    const layers: number[][] = [];
    for (let n = start; n; n = n.parentElement) {
      const c = parse(window.getComputedStyle(n).backgroundColor);
      if (c[3]! > 0) layers.push(c);
      if (c[3]! >= 1) break;
    }
    let base: number[] = [255, 255, 255];
    for (const c of layers.reverse()) base = over(c, base);
    return base;
  };
  const s = window.getComputedStyle(el);
  const surface = surfaceOf(el.parentElement);
  const controlFill = over(parse(s.backgroundColor), surface);
  let indicator: number[] | null = null;
  let kind = 'none';
  if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) {
    indicator = over(parse(s.outlineColor), surface);
    kind = 'outline';
  } else {
    const shadow = String(s.boxShadow).match(/rgba?\([^)]+\)/);
    if (shadow) {
      indicator = over(parse(shadow[0]), surface);
      kind = 'box-shadow';
    }
  }
  const borderWidth = parseFloat(s.borderTopWidth) || 0;
  const border =
    borderWidth > 0 && s.borderTopStyle !== 'none'
      ? ratio(over(parse(s.borderTopColor), surface), surface)
      : null;
  return {
    id: String(el.id ?? ''),
    tag: el.tagName,
    inJournal: Boolean(el.closest?.('#story-journal')),
    kind,
    offset: parseFloat(s.outlineOffset) || 0,
    againstSurface: indicator ? ratio(indicator, surface) : null,
    againstControl: indicator ? ratio(indicator, controlFill) : null,
    controlBoundaryVsSurface: border,
  };
}

async function focusReport(page: Page) {
  const out: any[] = [];
  await page.evaluate(() => window.document.body.focus());
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(focusIndicatorInPage);
    if (r) out.push(r);
  }
  return out;
}

function pngSize(buf: Buffer): { width: number; height: number } {
  assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG', 'PNG signature');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function sourceRevision(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown-revision';
  }
}

async function proveDynamicArrival(page: Page) {
  const count = (sel: string) => page.locator(sel).count();
  const active = () =>
    page.evaluate(() => {
      const a: any = window.document.activeElement;
      return {
        id: String(a?.id ?? ''),
        tag: String(a?.tagName ?? ''),
        text: String(a?.textContent ?? '').trim(),
        inNow: Boolean(a?.closest?.('#story-frame-now')),
        scrollY: window.scrollY,
      };
    });
  assert.equal(await count('#px-refresh-same'), 1, 'refresh control exists');
  assert.equal(await count('#px-deliver-new'), 1, 'deliver control exists');
  assert.ok((await count('#story-frame-now button')) > 0, 'choices exist');
  assert.equal(await count('.player-story-frame__arrival'), 0, 'no cue at start');

  // (1) Same passage ID refresh: focused choice keeps focus; no cue; no fade.
  await page.locator('#story-frame-now button').first().focus();
  const before = await active();
  assert.equal(before.inNow, true, 'a choice holds focus before refresh');
  await page.evaluate(() =>
    (window.document.querySelector('#px-refresh-same') as any).click(),
  );
  await page.waitForFunction(
    () => window.document.querySelector('#px-dynamic-state')?.textContent === '1:0',
  );
  const after = await active();
  assert.equal(after.text, before.text, 'same-ID refresh does not steal focus');
  assert.equal(after.inNow, true, 'focus stays on the choice');
  assert.equal(await count('.player-story-frame__arrival'), 0, 'no arrival cue');
  assert.equal(
    await count('.player-story-frame__passage[data-fade]'),
    0,
    'no arrival fade cue on refresh',
  );

  // (2) New passage ID: explicit control, no automatic focus/scroll move.
  await page.locator('#px-deliver-new').focus();
  const scrollBefore = (await active()).scrollY;
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => window.document.querySelector('#px-dynamic-state')?.textContent === '1:1',
  );
  await page
    .locator('.player-story-frame__arrival button')
    .waitFor({ timeout: 10_000 });
  assert.equal(await count('.player-story-frame__arrival button'), 1);
  assert.equal(
    (await page.locator('.player-story-frame__arrival button').innerText()).trim(),
    'Read new passage',
  );
  const arrived = await active();
  assert.equal(arrived.id, 'px-deliver-new', 'no automatic focus move on arrival');
  assert.equal(arrived.scrollY, scrollBefore, 'no automatic scroll jump');

  // Explicit activation moves focus to the Now heading.
  await page.locator('.player-story-frame__arrival button').click();
  const moved = await active();
  assert.ok(/^H[1-6]$/.test(moved.tag), `focus moved to heading (${moved.tag})`);
  assert.equal(moved.inNow, true, 'heading is inside the Now panel');
  assert.ok(moved.text.includes('The far side'), `heading text ${moved.text}`);
  assert.equal(await count('.player-story-frame__arrival'), 0, 'cue cleared');
}

test(
  'PX-E1-10 T02: rendered PlayerStoryFrame layout and accessibility',
  {
    timeout: 600_000,
    skip: enabled
      ? false
      : 'NOT RUN: OFFSCREEN_PX_E1_DISPOSABLE=1 not set (owner serves built Storybook on 127.0.0.1:6006; skip is not PASS)',
  },
  async (t) => {
    const runId = randomUUID().slice(0, 8);
    const revision = sourceRevision();
    const shotDir = join(tmpdir(), `px-e1-shots-${runId}`);
    mkdirSync(shotDir, { recursive: true });
    t.diagnostic(`screenshots (bounded, owner assessment): ${shotDir} revision=${revision}`);
    t.diagnostic(
      'axe-core (installed apps/web bundle) runs per fixture and viewport; manual owner visual/keyboard assessment still required',
    );
    const axeSource = readFileSync(
      createRequire(
        new URL('../../../../apps/web/package.json', import.meta.url),
      ).resolve('axe-core/axe.min.js'),
      'utf8',
    );
    const browser = await chromium.launch();
    try {
      for (const fixture of FIXTURES) {
        for (const width of VIEWPORTS) {
          await t.test(`${fixture} @${width}`, async () => {
            const context = await browser.newContext({
              viewport: { width, height: 800 },
            });
            try {
              const page = await context.newPage();
              await page.goto(
                `${STORYBOOK}/iframe.html?id=px-playerstoryframe--${fixture}&viewMode=story`,
              );
              await page
                .locator('.player-story-frame')
                .waitFor({ timeout: 30_000 });
              const m = await page.evaluate(measureInPage);
              assert.equal(
                m.errorDisplay,
                false,
                'fixture loaded, not an error',
              );
              assert.ok(
                m.overflowX <= 1,
                `no horizontal overflow (${m.overflowX})`,
              );
              if (fixture === 'rich-v-1') {
                // The stored appearance must actually have resolved (not neutral paint).
                const rich = await page.evaluate(() => {
                  const f = window.document.querySelector('.player-story-frame');
                  return {
                    style: f?.getAttribute('style') ?? '',
                    lighting: f?.getAttribute('data-lighting'),
                  };
                });
                assert.ok(
                  rich.style.includes('--px-accent: #d7a15a') &&
                    rich.style.includes('--px-reader-bg: #1c2830'),
                  `rich appearance resolved: ${rich.style.slice(0, 160)}`,
                );
                assert.ok(rich.lighting, 'rich presentation lighting resolved');
              }
              await page.evaluate(axeSource);
              const axeResult = await page.evaluate(async () => {
                const r = await (window as any).axe.run(
                  window.document.querySelector('.player-story-frame'),
                );
                return {
                  violations: r.violations.map((v: any) => ({
                    id: v.id,
                    impact: v.impact,
                    help: v.help,
                    nodes: v.nodes.map((n: any) => ({
                      target: n.target,
                      summary: String(n.failureSummary).slice(0, 240),
                    })),
                  })),
                  passes: r.passes.length,
                  incomplete: r.incomplete.map((v: any) => v.id),
                };
              });
              writeFileSync(
                join(shotDir, `axe-${fixture}-${width}w.json`),
                JSON.stringify(axeResult, null, 2),
              );
              t.diagnostic(
                `axe ${fixture}@${width} violations=${axeResult.violations.length} passes=${axeResult.passes} incomplete=[${axeResult.incomplete.join(',')}]`,
              );
              assert.deepEqual(
                axeResult.violations,
                [],
                'axe-core reports no violations on the reader frame',
              );
              assert.ok(m.paragraphs > 0, 'Now paragraphs exist');
              assert.ok(m.choiceButtons > 0, 'choice buttons exist');
              assert.ok(m.navLinks > 0, 'nav links exist');
              assert.equal(
                m.journalHidden && m.journalInert,
                true,
                'Journal hidden and inert',
              );
              for (const key of ['now', 'nav', 'choice'] as const) {
                assert.ok(
                  typeof m[key] === 'number' && m[key] >= 4.5,
                  `${key} contrast ${m[key]}`,
                );
              }
              if (fixture === 'long-reader') {
                assert.ok(m.paragraphs >= 10, 'ten long paragraphs');
                assert.ok(m.choiceButtons >= 6, 'six choices');
              }
              // Enlarged text: no horizontal overflow at 200 percent root size.
              await page.addStyleTag({
                content: 'html{font-size:200% !important}',
              });
              const big = await page.evaluate(measureInPage);
              if (big.overflowX > 1) {
                const rects = await page.evaluate(() => {
                  const vw = window.document.documentElement.clientWidth;
                  return [
                    ...window.document.querySelectorAll(
                      '.player-story-frame, .player-story-frame *',
                    ),
                  ]
                    .map((e) => ({ e, r: e.getBoundingClientRect() }))
                    .filter(({ r }) => r.right > vw + 1 || r.left < -1)
                    .slice(0, 10)
                    .map(
                      ({ e, r }) =>
                        `${e.tagName}.${String(e.className)} ${Math.round(r.left)}..${Math.round(r.right)}`,
                    );
                });
                t.diagnostic(`overflowing elements: ${JSON.stringify(rects)}`);
              }
              assert.ok(
                big.overflowX <= 1,
                `no overflow at enlarged text (${big.overflowX})`,
              );
              await page.addStyleTag({
                content: 'html{font-size:100% !important}',
              });

              // Keyboard: Journal content is never tabbable while hidden.
              const focus = await focusReport(page);
              assert.equal(
                focus.some((f) => f.inJournal),
                false,
                'inert Journal not tabbable',
              );
              assert.ok(focus.length > 0, 'keyboard focus stops exist');
              for (const f of focus) {
                assert.ok(
                  typeof f.againstSurface === 'number' &&
                    typeof f.againstControl === 'number',
                  `focus indicator present on ${f.tag}#${f.id} (${f.kind})`,
                );
                assert.ok(
                  f.againstSurface >= 3,
                  `focus vs surface ${f.againstSurface} on ${f.tag}#${f.id}`,
                );
                assert.ok(
                  f.againstControl >= 3 || f.offset > 0,
                  `focus vs control ${f.againstControl} on ${f.tag}#${f.id}`,
                );
                assert.ok(
                  f.controlBoundaryVsSurface === null ||
                    f.controlBoundaryVsSurface >= 3,
                  `control boundary ${f.controlBoundaryVsSurface} on ${f.tag}#${f.id}`,
                );
              }
              t.diagnostic(
                `${fixture}@${width} ${JSON.stringify({ now: m.now, nav: m.nav, choice: m.choice, minFocus: Math.min(...focus.map((f) => f.againstSurface)) })}`,
              );
              if (fixture === 'arrival-dynamic') {
                await proveDynamicArrival(page);
              }

              // Reduced motion.
              await page.emulateMedia({ reducedMotion: 'reduce' });
              const reduced = await page.evaluate(measureInPage);
              assert.ok(
                reduced.maxDurationSeconds <= 0.1,
                `reduced motion durations ${reduced.maxDurationSeconds}`,
              );
              // Forced colors: text stays distinguishable and layout holds.
              await page.emulateMedia({
                forcedColors: 'active',
                reducedMotion: 'no-preference',
              });
              const forced = await page.evaluate(measureInPage);
              assert.ok(forced.overflowX <= 1);
              assert.ok(
                typeof forced.now === 'number' && forced.now >= 4.5,
                `forced-colors contrast ${forced.now}`,
              );
              const shot = await page.screenshot({ fullPage: false });
              const file = join(
                shotDir,
                `${fixture}-${width}w-${revision}.png`,
              );
              writeFileSync(file, shot);
              const size = pngSize(shot);
              assert.ok(
                shot.byteLength > 2_000 && shot.byteLength < 5_000_000,
                `screenshot size ${shot.byteLength}`,
              );
              assert.deepEqual(size, { width, height: 800 }, 'screenshot dimensions');
              t.diagnostic(`screenshot ${file} (${shot.byteLength} bytes)`);
            } finally {
              await context.close();
            }
          });
        }
      }
    } finally {
      await browser.close();
    }
  },
);
