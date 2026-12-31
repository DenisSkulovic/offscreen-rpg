-- Invented data at the design load (DEV-71): 50,000 accounts, 60,000 stories, 600,000 passages.
-- Account u1 has 5,000 stories and story 1 has 3,000 passages. Foreign keys and triggers are off.
SET session_replication_role = replica;

CREATE FUNCTION i(p text, n bigint) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$SELECT md5(p || n)::uuid$$;
CREATE FUNCTION h(p text, n bigint) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT md5(p || n) || md5(n || p)$$;
-- The account of story s.
CREATE FUNCTION u(s bigint) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$SELECT CASE WHEN s <= 5000 THEN 1 ELSE s % 49999 + 2 END$$;
CREATE FUNCTION t(n bigint) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$SELECT timestamptz '2026-01-01 00:00Z' + n * interval '50 seconds'$$;
-- Passage p of story s is row n; every 12,000th is still being written.
CREATE TEMPORARY TABLE seed AS
  SELECT row_number() OVER () n, s, p
  FROM generate_series(1, 60000) s, LATERAL generate_series(1, CASE WHEN s = 1 THEN 3000 ELSE 10 END) p;
ANALYZE seed;

-- Sign-in and membership.
INSERT INTO "user" SELECT 'u' || s, 'N', 'e' || s || '@example.test', true, NULL, now(), now() FROM generate_series(1, 50000) s;
INSERT INTO account(id, account_id, provider_id, user_id, created_at, updated_at) SELECT 'a' || s, 'g' || s, 'github', 'u' || s, now(), now() FROM generate_series(1, 50000) s;
INSERT INTO session SELECT 's' || s, now() + (s % 60 - 30) * interval '1 day', 'tok' || s, now(), now(), NULL, NULL, 'u' || (s % 50000 + 1) FROM generate_series(1, 150000) s;
INSERT INTO verification SELECT 'v' || s, 'id' || s, 'x', now() - s * interval '1 minute', now(), now() FROM generate_series(1, 100000) s;
INSERT INTO billing_customer SELECT 'u' || s, 'cus' || s, false, t(s), t(s) FROM generate_series(1, 20000) s;
INSERT INTO billing_subscription SELECT 'sub' || s, 'u' || s, 'cus' || s, 'price', 'offer', CASE WHEN s % 4 = 0 THEN 'canceled' ELSE 'active' END, now(), false, NULL, 'in' || s, false, 1, t(s) FROM generate_series(1, 20000) s;
INSERT INTO billing_invoice SELECT 'in' || s, 'sub' || (s % 20000 + 1), 'u' || (s % 20000 + 1), 'paid', 100, 100, 'eur', false, 1, t(s) FROM generate_series(1, 200000) s;
INSERT INTO billing_event SELECT 'evt' || s, 'invoice.paid', 'in' || s, false, t(s), t(s), t(s), 1, t(s), NULL, CASE WHEN s % 2000 <> 0 THEN t(s) END, CASE WHEN s % 2000 <> 0 THEN 'applied' END FROM generate_series(1, 200000) s;
INSERT INTO billing_operation(id, user_id, kind, state, idempotency_key, request, created_at, updated_at) SELECT i('bo', s), 'u' || (s % 20000 + 1), 'checkout', CASE WHEN s <= 200 THEN 'open' ELSE 'succeeded' END, 'ik' || s, '{}', t(s), t(s) FROM generate_series(1, 40000) s;

-- Storytellers.
INSERT INTO storyteller_profile SELECT i('p', s), CASE WHEN s < 5 THEN 'builtin' ELSE 'custom' END, CASE WHEN s < 5 THEN 'b' || s END, s % 20 = 0, false, t(s) FROM generate_series(0, 20004) s;
INSERT INTO storyteller_profile_member SELECT i('p', s), 'u' || (s % 20000 + 1), 'OWNER', t(s) FROM generate_series(5, 20004) s;
INSERT INTO storyteller_profile_revision SELECT i('r', s), i('p', s), 1, 'N' || s, 'D', repeat('body ', 50), h('r', s), '{}', 'u1', t(s) FROM generate_series(0, 20004) s;

-- Stories.
INSERT INTO story SELECT i('s', s), 'A story ' || s, 'active', i('c', s), 1, t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_member SELECT i('m', s), i('s', s), 'u' || u(s), true, true, true, t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_member SELECT i('n', s), i('s', s), 'v' || (s % 49999), false, s % 5 > 0, false, t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_configuration(story_id, revision, profile_id, profile_revision_id, direction, created_at) SELECT i('s', s), 1, i('p', s % 20005), i('r', s % 20005), '"A prompt"', t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_configuration_reference SELECT i('s', s), 1, i('d', s % 50000), 1, 'ref', t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_setting SELECT i('s', s), 'live', false, t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_receipt SELECT 'u' || u(s), 'k' || s, 'create-story', h('k', s), i('s', s), 1, t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_step(id, story_id, base, kind, configuration_revision, capture, published_passage, created_at) SELECT i('e', n), i('s', s), p - 1, CASE WHEN p = 1 THEN 'opening' ELSE 'continuation' END, 1, '{}', CASE WHEN n % 12000 <> 0 THEN p END, t(n) FROM seed;
INSERT INTO story_choice SELECT i('s', s), p - 1, 0, 'u' || u(s), i('e', n), t(n) FROM seed WHERE p > 1;
INSERT INTO story_attempt(id, story_id, step_id, number, state, actor_id, operation_id, cap_microusd, start_deadline, created_at, updated_at, recovery_examined_at) SELECT i('a', n), i('s', s), i('e', n), 1, CASE WHEN n % 12000 = 0 THEN 'running' ELSE 'published' END, 'u' || u(s), i('o', n), 100000, t(n), t(n), t(n), t(n) FROM seed;
INSERT INTO story_passage(story_id, number, title, text_id, options, profile_revision, library_edition, at_hand, step_id, published_at) SELECT i('s', s), p, 'Passage', i('x', n * 4), '["one","two"]', 1, p, '[]', i('e', n), t(n) FROM seed WHERE n % 12000 <> 0;
INSERT INTO agent_turn SELECT i('a', n), i('s', s) FROM seed;
INSERT INTO story_workspace_revision(story_id, step_id, path, revision, text_id, deleted, attempt_id, tool_call_key, created_at) SELECT i('s', s), i('e', n), 'f' || k || '.md', p, i('x', n * 4 + k), false, i('a', n), 'c' || k, t(n) FROM seed, generate_series(1, 2) k;
INSERT INTO model_image_job(id, operation_id, consumer, subject, route, state, submission, deadline, content_type, width, height, byte_size, image_sha256, created_at, updated_at) SELECT i('j', s), i('o', s), 'story', 'x', 'r', CASE WHEN s % 600 = 0 THEN 'pending' ELSE 'delivered' END, 'accepted', t(s), 'image/png', 1, 1, 1, h('j', s), t(s), t(s) FROM generate_series(1, 60000) s;
INSERT INTO story_illustration_offer(story_id, passage_number, number) SELECT i('s', s), 1, 1 FROM generate_series(1, 60000) s;
INSERT INTO story_illustration(id, story_id, passage_number, offer_number, actor_id, job_id, state, created_at, updated_at) SELECT i('l', s), i('s', s), 1, 1, 'u' || u(s), i('j', s), CASE WHEN s % 600 = 0 THEN 'pending' ELSE 'shown' END, t(s), t(s) FROM generate_series(1, 60000) s;
INSERT INTO model_image_job_disposal(id, created_at) SELECT i('j', s), t(s) FROM generate_series(1, 2000) s;
INSERT INTO story_inspection_audit SELECT i('q', s), 'dev', i('s', s), 'step', true, t(s) FROM generate_series(1, 5000) s;

-- Texts and tool calls.
INSERT INTO text_scope(id) SELECT i('s', s) FROM generate_series(1, 60000) s UNION ALL SELECT i('c', s) FROM generate_series(1, 60000) s UNION ALL SELECT i('d', s) FROM generate_series(0, 49999) s;
INSERT INTO stored_text(id, scope_id, digest, byte_length, encoding, depth, chain_bytes, payload, created_at) SELECT i('x', n * 4 + k), i('s', s), h('x', n * 4 + k), 200, 'raw', 0, 200, decode(repeat(md5(n::text || k), 12), 'hex'), t(n) FROM seed, generate_series(0, 2) k;
INSERT INTO agent_tool_call(scope_id, turn_id, effect_key, tool, input_digest, state, result_text_id, created_at, sequence) SELECT i('s', s), i('a', n), 'c' || k, 'read', h('t', n), 'applied', i('x', n * 4 + k % 3), t(n), n * 4 + k FROM seed, generate_series(1, 3) k;

-- Libraries: one managed collection for each story, 50,000 of people; u1 also reads 5,000 of them.
INSERT INTO document_collection SELECT i('c', s), 'u' || u(s), i('co', s), h('c', s), 'managed', i('s', s)::text, NULL, false, t(s) FROM generate_series(1, 60000) s;
INSERT INTO document_collection SELECT i('d', s), 'u' || (s + 1), i('do', s), h('d', s), 'ordinary', NULL, NULL, s % 50 = 0, t(s) FROM generate_series(0, 49999) s;
INSERT INTO collection_grant SELECT i('d', s), 'u' || (s + 1), 'owner', t(s) FROM generate_series(0, 49999) s;
INSERT INTO collection_grant SELECT i('d', s), 'u1', 'reader', t(s) FROM generate_series(1, 5000) s;
INSERT INTO collection_edition SELECT i('c', s), 0, 'L' || s, NULL, t(s) FROM generate_series(1, 60000) s;
INSERT INTO collection_edition SELECT i('d', s), 0, 'L' || s, NULL, t(s) FROM generate_series(0, 49999) s;
INSERT INTO collection_edition SELECT i('d', s), 1, 'L' || s, i('dp', s), t(s) FROM generate_series(0, 49999) s;
INSERT INTO collection_edition SELECT i('c', s), p, 'L', i('ep', n), t(n) FROM seed;
INSERT INTO collection_operation SELECT i('c', s), i('ep', n), 'u' || u(s), 'publish-managed-edition', h('e', n), 'edition-created', p, t(n) FROM seed;
INSERT INTO collection_indexed_edition SELECT i('c', s), p, 'eager' FROM seed;
INSERT INTO collection_document SELECT i('dd', s * 8 + k), i('c', s), t(s) FROM generate_series(1, 60000) s, generate_series(0, 7) k;
INSERT INTO collection_document_version(collection_id, document_id, from_edition, to_edition, version_id, path, title, media_type, labels, body_text_id) SELECT i('c', s), i('dd', s * 8 + k), 1, CASE WHEN k = 0 THEN 2 END, i('v0', s * 8 + k), 'people/doc' || k || '.md', 'Doc', 'text/markdown', '{}', i('y', s * 8 + k) FROM generate_series(1, 60000) s, generate_series(0, 7) k;
INSERT INTO collection_document_version(collection_id, document_id, from_edition, to_edition, version_id, path, title, media_type, labels, body_text_id) SELECT i('c', s), i('dd', s * 8), p, CASE WHEN p < CASE WHEN s = 1 THEN 3000 ELSE 10 END THEN p + 1 END, i('v1', n), 'people/doc0.md', 'Doc', 'text/markdown', '{}', i('z', n) FROM seed WHERE p > 1;
INSERT INTO collection_search_text(collection_id, text_id, text, utf8_bytes) SELECT i('c', s), i('y', s * 8 + k), body, octet_length(body) FROM generate_series(1, 8000) s, generate_series(0, 7) k, LATERAL (SELECT 'Mira ' || repeat(md5((s * 8 + k)::text) || ' ', 4) || 'sword' AS body) b;
INSERT INTO collection_search_chunk(collection_id, text_id, chunk_ordinal, start_cp, end_cp, tsv) SELECT i('c', s), i('y', s * 8 + k), 0, 0, 140, to_tsvector('simple', 'Mira ' || md5((s * 8 + k)::text) || ' sword') FROM generate_series(1, 8000) s, generate_series(0, 7) k;

-- Spending.
INSERT INTO usage_account SELECT i('ac', s), 'u' || s, t(s) FROM generate_series(1, 50000) s;
INSERT INTO usage_operation(id, task_key, mode, account_id, cap_microusd, max_attempts, deadline, actor_id, purpose, subject_id, opened_at, opened_day, closed_at, outcome, attempt_count) SELECT i('o', n), 'task' || n, 'live', i('ac', u(s)), 100000, 20, t(n), 'u' || u(s), 'story', i('s', s)::text, t(n), t(n)::date, CASE WHEN n % 12000 <> 0 THEN t(n) END, CASE WHEN n % 12000 <> 0 THEN 'delivered' END, 2 FROM seed;
INSERT INTO usage_allocation SELECT i('o', n), 'openrouter', 'p', 'm', 100000, 5000, 0 FROM seed;
INSERT INTO usage_attempt(id, operation_id, attempt_key, source, provider, item, amount_microusd, state, effect_id, cost_usd, cost_microusd, cost_basis, reconcile_after, created_at, authorized_at, ended_at) SELECT i('ua', n * 2 + k), i('o', n), 'k' || k, 'openrouter', 'p', 'm', 50000, 'settled', 'ef' || (n * 2 + k), 0.0025, 2500, 'reported', CASE WHEN n % 3000 = 0 THEN t(n) END, t(n), t(n), t(n) FROM seed, generate_series(0, 1) k;
INSERT INTO usage_settlement(id, attempt_id, effect_id, cost_usd, basis, seq, delta_microusd, reporter, recorded_at) SELECT i('us', n * 2 + k), i('ua', n * 2 + k), 'ef' || (n * 2 + k), 0.0025, 'reported', 1, 2500, 'x', t(n) FROM seed, generate_series(0, 1) k;
INSERT INTO model_call(id, operation_id, ordinal, scope_id, deadline, input_text_id, reservation_key, usage_attempt_id, state, result_text_id, created_at) SELECT i('mc', n * 2 + k), i('o', n), k + 1, i('s', s), t(n), i('x', n * 4 + k), 'k' || k, i('ua', n * 2 + k), 'settled', i('x', n * 4 + k + 1), t(n) FROM seed, generate_series(0, 1) k;
INSERT INTO usage_meter(id, mode, account_id, source, provider, item, settled_microusd, held_microusd) SELECT i('um', a * 3 + k), 'live', i('ac', a), CASE WHEN k > 0 THEN 'openrouter' END, CASE WHEN k > 1 THEN 'p' END, CASE WHEN k > 1 THEN 'm' END, 5000, 0 FROM generate_series(1, 50000) a, generate_series(0, 2) k;
INSERT INTO usage_meter(id, mode, settled_microusd, held_microusd) VALUES (i('um', 0), 'live', 1, 0);
INSERT INTO usage_meter_day SELECT i('um', a * 3), date '2026-12-29' - d, 100 FROM generate_series(0, 50000) a, generate_series(0, 29) d;
INSERT INTO usage_limit(id, mode, account_id, "window", amount_microusd, version, updated_at) SELECT i('ul', a * 2 + k), 'live', i('ac', a), CASE WHEN k = 0 THEN 'month' ELSE 'day' END, 1000000, 1, t(a) FROM generate_series(1, 50000) a, generate_series(0, 1) k;
INSERT INTO usage_limit_change(change_id, limit_id, version, kind, amount_microusd, operator_id, reason, changed_at) SELECT i('lc', a), i('ul', a), 1, 'set', 1000000, 'op', 'r', t(a) FROM generate_series(2, 100001) a;
INSERT INTO usage_limit_window SELECT i('ul', a * 2), t(d * 50000), t((d + 1) * 50000), 10 FROM generate_series(1, 50000) a, generate_series(1, 6) d;
INSERT INTO usage_operation_window SELECT i('o', n), i('ul', u(s) * 2), t(50000) FROM seed;
INSERT INTO usage_freeze_change SELECT i('fc', a), i('ac', a), 1, true, 'op', 'r', t(a) FROM generate_series(1, 5000) a;
INSERT INTO admin.access_audit(id, observed_at, actor_user_id, environment, action, purpose, outcome, designation_id, subject_user_id, correlation_id, coverage) SELECT i('au', s), t(s), 'op' || (s % 5), 'offscreen-0123456789abcdef', 'account.summary.read', 'local-development-administration', 'disclosure-authorized', i('ds', 1), 'u' || s, i('cr', s), 'subject' FROM generate_series(1, 50000) s;

SET session_replication_role = origin;
DROP FUNCTION i, h, u, t;
