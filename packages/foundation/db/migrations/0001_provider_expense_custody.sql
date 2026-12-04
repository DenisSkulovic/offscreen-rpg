CREATE TABLE "usage_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_key" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	"revision" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_account_account_key_unique" UNIQUE("account_key"),
	CONSTRAINT "usage_account_key_check" CHECK (octet_length(account_key) between 1 and 256),
	CONSTRAINT "usage_account_owner_check" CHECK (octet_length(owner_user_id) between 1 and 256),
	CONSTRAINT "usage_account_revision_check" CHECK ("usage_account"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "usage_admin_action" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"operator_id" text NOT NULL,
	"lane_id" uuid NOT NULL,
	"account_id" uuid,
	"attempt_id" uuid,
	"incident_id" uuid,
	"scope_kind" text,
	"scope_key" text,
	"expected_revision" bigint,
	"result_revision" bigint,
	"command_digest" text NOT NULL,
	"evidence_digest" text NOT NULL,
	"resolution_evidence" jsonb NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_admin_action_kind_check" CHECK (kind in ('create_lane', 'configure_lane', 'create_account', 'control_account', 'publish_policy', 'reconcile_attempt', 'acknowledge_incident', 'resume_lane')),
	CONSTRAINT "usage_admin_action_operator_check" CHECK (octet_length(operator_id) between 1 and 256),
	CONSTRAINT "usage_admin_action_command_digest_check" CHECK (command_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_admin_action_evidence_digest_check" CHECK (evidence_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_admin_action_reason_check" CHECK (octet_length("usage_admin_action"."reason") between 1 and 1024),
	CONSTRAINT "usage_admin_action_revision_check" CHECK (("usage_admin_action"."expected_revision" is null or "usage_admin_action"."expected_revision" >= 0)
        and ("usage_admin_action"."result_revision" is null or "usage_admin_action"."result_revision" > 0)),
	CONSTRAINT "usage_admin_action_scope_check" CHECK (("usage_admin_action"."scope_kind" is null) = ("usage_admin_action"."scope_key" is null)
        and ("usage_admin_action"."scope_kind" is null or "usage_admin_action"."scope_kind" in ('platform', 'account', 'story'))
        and ("usage_admin_action"."kind" = 'publish_policy') = ("usage_admin_action"."scope_kind" is not null)),
	CONSTRAINT "usage_admin_action_target_check" CHECK (case "usage_admin_action"."kind"
        when 'create_lane' then "usage_admin_action"."account_id" is null and "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."result_revision" is not null
        when 'configure_lane' then "usage_admin_action"."account_id" is null and "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."expected_revision" is not null and "usage_admin_action"."result_revision" is not null
        when 'create_account' then "usage_admin_action"."account_id" is not null and "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."result_revision" is not null
        when 'control_account' then "usage_admin_action"."account_id" is not null and "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."expected_revision" is not null and "usage_admin_action"."result_revision" is not null
        when 'publish_policy' then "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."expected_revision" is not null and "usage_admin_action"."result_revision" is not null
        when 'reconcile_attempt' then "usage_admin_action"."account_id" is null and "usage_admin_action"."attempt_id" is not null and "usage_admin_action"."incident_id" is null
        when 'acknowledge_incident' then "usage_admin_action"."account_id" is null and "usage_admin_action"."attempt_id" is not null and "usage_admin_action"."incident_id" is not null
        when 'resume_lane' then "usage_admin_action"."account_id" is null and "usage_admin_action"."attempt_id" is null and "usage_admin_action"."incident_id" is null
          and "usage_admin_action"."expected_revision" is not null and "usage_admin_action"."result_revision" is not null
        else false end)
);
--> statement-breakpoint
CREATE TABLE "usage_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operation_id" uuid NOT NULL,
	"lane_id" uuid NOT NULL,
	"logical_attempt_id" text NOT NULL,
	"physical_dispatch_key" text NOT NULL,
	"execution_binding" jsonb NOT NULL,
	"wire_digest" text NOT NULL,
	"quote_digest" text NOT NULL,
	"quote_evidence" jsonb NOT NULL,
	"reserved_microusd" bigint NOT NULL,
	"ordinal" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"quote_expires_at" timestamp with time zone NOT NULL,
	"permit_expires_at" timestamp with time zone,
	"dispatch_committed_at" timestamp with time zone,
	"state" text NOT NULL,
	"effect_issuer" text,
	"billing_namespace" text,
	"provider_effect_id" text,
	"actual_usd" numeric,
	"final_observation_id" uuid,
	"release_observation_id" uuid,
	"finalized_at" timestamp with time zone,
	CONSTRAINT "usage_attempt_operation_ordinal_unique" UNIQUE("operation_id","ordinal"),
	CONSTRAINT "usage_attempt_operation_physical_key_unique" UNIQUE("operation_id","physical_dispatch_key"),
	CONSTRAINT "usage_attempt_logical_id_check" CHECK (octet_length(logical_attempt_id) between 1 and 256),
	CONSTRAINT "usage_attempt_physical_key_check" CHECK (octet_length(physical_dispatch_key) between 1 and 256),
	CONSTRAINT "usage_attempt_wire_digest_check" CHECK (wire_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_attempt_quote_digest_check" CHECK (quote_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_attempt_reserved_check" CHECK ("usage_attempt"."reserved_microusd" > 0),
	CONSTRAINT "usage_attempt_ordinal_check" CHECK ("usage_attempt"."ordinal" > 0),
	CONSTRAINT "usage_attempt_state_check" CHECK (state in ('reserved', 'dispatch_committed', 'uncertain', 'settled', 'released')),
	CONSTRAINT "usage_attempt_effect_shape_check" CHECK (("usage_attempt"."effect_issuer" is null and "usage_attempt"."billing_namespace" is null and "usage_attempt"."provider_effect_id" is null)
        or ("usage_attempt"."effect_issuer" is not null and "usage_attempt"."billing_namespace" is not null and "usage_attempt"."provider_effect_id" is not null)),
	CONSTRAINT "usage_attempt_effect_text_check" CHECK ("usage_attempt"."effect_issuer" is null
        or (octet_length("usage_attempt"."effect_issuer") between 1 and 256
          and octet_length("usage_attempt"."billing_namespace") between 1 and 256
          and octet_length("usage_attempt"."provider_effect_id") between 1 and 256)),
	CONSTRAINT "usage_attempt_actual_usd_check" CHECK ("usage_attempt"."actual_usd" is null
        or ("usage_attempt"."actual_usd" >= 0 and "usage_attempt"."actual_usd" < 1e50::numeric and scale("usage_attempt"."actual_usd") <= 50)),
	CONSTRAINT "usage_attempt_state_shape_check" CHECK ((
        "usage_attempt"."state" = 'reserved'
        and "usage_attempt"."dispatch_committed_at" is null and "usage_attempt"."permit_expires_at" is null
        and "usage_attempt"."finalized_at" is null and "usage_attempt"."actual_usd" is null
        and "usage_attempt"."final_observation_id" is null and "usage_attempt"."release_observation_id" is null
        and "usage_attempt"."provider_effect_id" is null
      ) or (
        "usage_attempt"."state" in ('dispatch_committed', 'uncertain')
        and "usage_attempt"."dispatch_committed_at" is not null and "usage_attempt"."permit_expires_at" is not null
        and "usage_attempt"."finalized_at" is null and "usage_attempt"."actual_usd" is null
        and "usage_attempt"."final_observation_id" is null and "usage_attempt"."release_observation_id" is null
      ) or (
        "usage_attempt"."state" = 'settled'
        and "usage_attempt"."dispatch_committed_at" is not null and "usage_attempt"."permit_expires_at" is not null
        and "usage_attempt"."finalized_at" is not null and "usage_attempt"."actual_usd" is not null
        and "usage_attempt"."final_observation_id" is not null and "usage_attempt"."release_observation_id" is null
      ) or (
        "usage_attempt"."state" = 'released'
        and "usage_attempt"."dispatch_committed_at" is null and "usage_attempt"."permit_expires_at" is null
        and "usage_attempt"."actual_usd" is null and "usage_attempt"."final_observation_id" is null
        and "usage_attempt"."release_observation_id" is not null and "usage_attempt"."finalized_at" is not null
        and "usage_attempt"."provider_effect_id" is null
      ))
);
--> statement-breakpoint
CREATE TABLE "usage_lane" (
	"id" uuid PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"billing_namespace" text NOT NULL,
	"mode" text NOT NULL,
	"revision" bigint NOT NULL,
	"last_resume_revision" bigint NOT NULL,
	"route_approvals" jsonb NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_lane_issuer_namespace_unique" UNIQUE("issuer","billing_namespace"),
	CONSTRAINT "usage_lane_issuer_check" CHECK (octet_length(issuer) between 1 and 256),
	CONSTRAINT "usage_lane_namespace_check" CHECK (octet_length(billing_namespace) between 1 and 256),
	CONSTRAINT "usage_lane_mode_check" CHECK (mode in ('disabled', 'synthetic_only')),
	CONSTRAINT "usage_lane_revision_check" CHECK ("usage_lane"."revision" > 0),
	CONSTRAINT "usage_lane_resume_revision_check" CHECK ("usage_lane"."last_resume_revision" >= 0 and "usage_lane"."last_resume_revision" <= "usage_lane"."revision")
);
--> statement-breakpoint
CREATE TABLE "usage_observation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"digest" text NOT NULL,
	"actor_id" text NOT NULL,
	"source" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"requires_hold" boolean NOT NULL,
	"hold_lane_revision" bigint,
	CONSTRAINT "usage_observation_attempt_digest_unique" UNIQUE("attempt_id","digest"),
	CONSTRAINT "usage_observation_attempt_id_unique" UNIQUE("attempt_id","id"),
	CONSTRAINT "usage_observation_kind_check" CHECK (kind in ('partial', 'final_charge', 'uncertain', 'conflict', 'known_noncharge', 'verified_pre_send_abort', 'release_reserved')),
	CONSTRAINT "usage_observation_source_check" CHECK (source in ('guard', 'operator', 'runtime')),
	CONSTRAINT "usage_observation_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_observation_actor_check" CHECK (octet_length(actor_id) between 1 and 256),
	CONSTRAINT "usage_observation_hold_check" CHECK (("usage_observation"."requires_hold" and "usage_observation"."hold_lane_revision" is not null and "usage_observation"."hold_lane_revision" > 0)
        or (not "usage_observation"."requires_hold" and "usage_observation"."hold_lane_revision" is null))
);
--> statement-breakpoint
CREATE TABLE "usage_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"task_namespace" text NOT NULL,
	"task_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"lane_id" uuid NOT NULL,
	"actor_id" text NOT NULL,
	"beneficiary_user_id" text NOT NULL,
	"purpose" text NOT NULL,
	"story_id" text,
	"capability" text NOT NULL,
	"route_id" text NOT NULL,
	"route_version" text NOT NULL,
	"provider_id" text NOT NULL,
	"model_id" text NOT NULL,
	"price_digest" text NOT NULL,
	"admission_digest" text NOT NULL,
	"scope_revisions" jsonb NOT NULL,
	"execution_binding" jsonb NOT NULL,
	"cap_microusd" bigint NOT NULL,
	"max_physical_dispatches" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"closed_to_new_at" timestamp with time zone,
	"close_reason" text,
	"close_digest" text,
	CONSTRAINT "usage_operation_task_unique" UNIQUE("task_namespace","task_id"),
	CONSTRAINT "usage_operation_id_lane_unique" UNIQUE("id","lane_id"),
	CONSTRAINT "usage_operation_task_namespace_check" CHECK (octet_length(task_namespace) between 1 and 128),
	CONSTRAINT "usage_operation_task_id_check" CHECK (octet_length(task_id) between 1 and 256),
	CONSTRAINT "usage_operation_actor_check" CHECK (octet_length(actor_id) between 1 and 256),
	CONSTRAINT "usage_operation_beneficiary_check" CHECK (octet_length(beneficiary_user_id) between 1 and 256),
	CONSTRAINT "usage_operation_purpose_check" CHECK (octet_length(purpose) between 1 and 128),
	CONSTRAINT "usage_operation_story_check" CHECK ("usage_operation"."story_id" is null or octet_length("usage_operation"."story_id") between 1 and 256),
	CONSTRAINT "usage_operation_capability_check" CHECK (octet_length(capability) between 1 and 128),
	CONSTRAINT "usage_operation_route_id_check" CHECK (octet_length(route_id) between 1 and 256),
	CONSTRAINT "usage_operation_route_version_check" CHECK (octet_length(route_version) between 1 and 256),
	CONSTRAINT "usage_operation_provider_check" CHECK (octet_length(provider_id) between 1 and 256),
	CONSTRAINT "usage_operation_model_check" CHECK (octet_length(model_id) between 1 and 256),
	CONSTRAINT "usage_operation_price_digest_check" CHECK (price_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_operation_admission_digest_check" CHECK (admission_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_operation_cap_check" CHECK ("usage_operation"."cap_microusd" > 0),
	CONSTRAINT "usage_operation_max_dispatches_check" CHECK ("usage_operation"."max_physical_dispatches" between 1 and 1000),
	CONSTRAINT "usage_operation_expiry_check" CHECK ("usage_operation"."expires_at" > "usage_operation"."created_at"),
	CONSTRAINT "usage_operation_close_shape_check" CHECK (("usage_operation"."closed_to_new_at" is null and "usage_operation"."close_reason" is null and "usage_operation"."close_digest" is null)
        or ("usage_operation"."closed_to_new_at" is not null and "usage_operation"."close_reason" is not null and "usage_operation"."close_digest" is not null)),
	CONSTRAINT "usage_operation_close_reason_check" CHECK ("usage_operation"."close_reason" is null or octet_length("usage_operation"."close_reason") between 1 and 1024),
	CONSTRAINT "usage_operation_close_digest_check" CHECK ("usage_operation"."close_digest" is null or "usage_operation"."close_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "usage_policy_revision" (
	"scope_kind" text NOT NULL,
	"scope_key" text NOT NULL,
	"revision" bigint NOT NULL,
	"rules" jsonb NOT NULL,
	"digest" text NOT NULL,
	"actor_id" text NOT NULL,
	"evidence_digest" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_policy_revision_pk" PRIMARY KEY("scope_kind","scope_key","revision"),
	CONSTRAINT "usage_policy_revision_scope_kind_check" CHECK (scope_kind in ('platform', 'account', 'story')),
	CONSTRAINT "usage_policy_revision_scope_key_check" CHECK (octet_length(scope_key) between 1 and 256),
	CONSTRAINT "usage_policy_revision_platform_key_check" CHECK ("usage_policy_revision"."scope_kind" <> 'platform' or "usage_policy_revision"."scope_key" = 'platform'),
	CONSTRAINT "usage_policy_revision_account_key_check" CHECK ("usage_policy_revision"."scope_kind" <> 'account' or "usage_policy_revision"."scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "usage_policy_revision_revision_check" CHECK ("usage_policy_revision"."revision" > 0),
	CONSTRAINT "usage_policy_revision_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "usage_policy_revision_actor_check" CHECK (octet_length(actor_id) between 1 and 256),
	CONSTRAINT "usage_policy_revision_evidence_digest_check" CHECK (evidence_digest ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_lane_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."usage_lane"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_account_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_attempt_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."usage_attempt"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_incident_fk" FOREIGN KEY ("attempt_id","incident_id") REFERENCES "public"."usage_observation"("attempt_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_policy_fk" FOREIGN KEY ("scope_kind","scope_key","result_revision") REFERENCES "public"."usage_policy_revision"("scope_kind","scope_key","revision") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_operation_lane_fk" FOREIGN KEY ("operation_id","lane_id") REFERENCES "public"."usage_operation"("id","lane_id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_final_observation_fk" FOREIGN KEY ("id","final_observation_id") REFERENCES "public"."usage_observation"("attempt_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_release_observation_fk" FOREIGN KEY ("id","release_observation_id") REFERENCES "public"."usage_observation"("attempt_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_observation" ADD CONSTRAINT "usage_observation_attempt_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."usage_attempt"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_account_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_lane_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."usage_lane"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_admin_action_incident_ack_unique" ON "usage_admin_action" USING btree ("incident_id") WHERE "usage_admin_action"."kind" = 'acknowledge_incident';--> statement-breakpoint
CREATE UNIQUE INDEX "usage_attempt_effect_unique" ON "usage_attempt" USING btree ("effect_issuer","billing_namespace","provider_effect_id") WHERE "usage_attempt"."provider_effect_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_attempt_lane_possibly_sent_unique" ON "usage_attempt" USING btree ("lane_id") WHERE "usage_attempt"."state" in ('dispatch_committed', 'uncertain');--> statement-breakpoint
CREATE INDEX "usage_attempt_operation_idx" ON "usage_attempt" USING btree ("operation_id");--> statement-breakpoint
CREATE INDEX "usage_attempt_settled_idx" ON "usage_attempt" USING btree ("dispatch_committed_at","operation_id") WHERE "usage_attempt"."state" = 'settled';--> statement-breakpoint
CREATE INDEX "usage_attempt_unresolved_idx" ON "usage_attempt" USING btree ("state","dispatch_committed_at") WHERE "usage_attempt"."state" in ('dispatch_committed', 'uncertain');--> statement-breakpoint
CREATE INDEX "usage_operation_open_scope_idx" ON "usage_operation" USING btree ("account_id","story_id","lane_id","closed_to_new_at");--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE "public"."usage_lane", "public"."usage_account", "public"."usage_policy_revision", "public"."usage_operation", "public"."usage_attempt", "public"."usage_observation", "public"."usage_admin_action" FROM PUBLIC, "game_runtime";
--> statement-breakpoint
DO $usage_acl$
DECLARE
  migrator oid;
  runtime oid;
  tables text[] := ARRAY['usage_lane', 'usage_account', 'usage_policy_revision', 'usage_operation', 'usage_attempt', 'usage_observation', 'usage_admin_action'];
  t text;
  rel oid;
  priv text;
BEGIN
  IF current_user <> 'game_migrate' OR session_user <> 'game_migrate' THEN
    RAISE EXCEPTION 'usage ACL assertion: migration must run as game_migrate login';
  END IF;
  SELECT oid INTO migrator FROM pg_roles
    WHERE rolname = 'game_migrate' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb
      AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls;
  SELECT oid INTO runtime FROM pg_roles
    WHERE rolname = 'game_runtime' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb
      AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls;
  IF migrator IS NULL OR runtime IS NULL THEN
    RAISE EXCEPTION 'usage ACL assertion: game_migrate/game_runtime absent or not ordinary login roles';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member IN (migrator, runtime)) THEN
    RAISE EXCEPTION 'usage ACL assertion: unexpected role membership';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database() AND datdba = runtime)
    OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public' AND nspowner = runtime) THEN
    RAISE EXCEPTION 'usage ACL assertion: runtime owns the database or public schema';
  END IF;
  IF has_database_privilege(runtime, current_database(), 'CREATE')
    OR has_schema_privilege(runtime, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'usage ACL assertion: runtime may create in the database or public schema';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname LIKE 'usage\_%' AND c.relkind NOT IN ('i', 'I')
      AND c.relname <> ALL (tables)
  ) THEN
    RAISE EXCEPTION 'usage ACL assertion: unexpected usage_* relation';
  END IF;
  FOREACH t IN ARRAY tables LOOP
    SELECT c.oid INTO rel FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = t AND c.relkind = 'r' AND c.relowner = migrator;
    IF rel IS NULL THEN
      RAISE EXCEPTION 'usage ACL assertion: public.% missing, not an ordinary table or not owned by game_migrate', t;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_class c,
        LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      WHERE c.oid = rel AND a.grantee <> c.relowner
    ) THEN
      RAISE EXCEPTION 'usage ACL assertion: public.% has a non-owner table grant', t;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_attribute at,
        LATERAL aclexplode(at.attacl) a
      WHERE at.attrelid = rel AND at.attnum > 0 AND NOT at.attisdropped
        AND at.attacl IS NOT NULL AND a.grantee <> (SELECT relowner FROM pg_class WHERE oid = rel)
    ) THEN
      RAISE EXCEPTION 'usage ACL assertion: public.% has a non-owner column grant', t;
    END IF;
    FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
      IF has_table_privilege(runtime, rel, priv) THEN
        RAISE EXCEPTION 'usage ACL assertion: game_runtime has % on public.%', priv, t;
      END IF;
    END LOOP;
    FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] LOOP
      IF has_any_column_privilege(runtime, rel, priv) THEN
        RAISE EXCEPTION 'usage ACL assertion: game_runtime has column % on public.%', priv, t;
      END IF;
    END LOOP;
  END LOOP;
END
$usage_acl$;
