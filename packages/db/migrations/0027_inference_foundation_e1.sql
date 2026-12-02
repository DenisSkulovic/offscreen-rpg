CREATE TABLE "inference_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operation_id" uuid NOT NULL,
	"activity_id" "bytea" NOT NULL,
	"ordinal" integer NOT NULL,
	"native_attempt" integer DEFAULT 1 NOT NULL,
	"phase" text NOT NULL,
	"wire_hash" text NOT NULL,
	"wire_bytes" integer NOT NULL,
	"route_hash" text NOT NULL,
	"state" text NOT NULL,
	"revision" integer NOT NULL,
	"reservation_requests" bigint NOT NULL,
	"reservation_input_tokens" bigint NOT NULL,
	"reservation_generated_tokens" bigint NOT NULL,
	"reservation_background_jobs" bigint NOT NULL,
	"reservation_microusd" bigint NOT NULL,
	"actual_requests" bigint,
	"actual_input_tokens" bigint,
	"actual_generated_tokens" bigint,
	"actual_background_jobs" bigint,
	"actual_microusd" bigint,
	"dispatch_at" timestamp (3) with time zone,
	"settled_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"dispatch_receipt" jsonb,
	"dispatch_hash" text,
	"receipt" jsonb,
	"receipt_hash" text,
	"result" jsonb,
	"result_hash" text,
	"partial_evidence" jsonb,
	"conflict_evidence" jsonb,
	"outcome" text,
	"failure_code" text,
	CONSTRAINT "inference_attempt_id_operation" UNIQUE("id","operation_id"),
	CONSTRAINT "inference_attempt_operation_activity" UNIQUE("operation_id","activity_id"),
	CONSTRAINT "inference_attempt_operation_ordinal" UNIQUE("operation_id","ordinal"),
	CONSTRAINT "inference_attempt_state" CHECK ("inference_attempt"."state" IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')),
	CONSTRAINT "inference_attempt_revision" CHECK ("inference_attempt"."revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_attempt_ordinal" CHECK ("inference_attempt"."ordinal" BETWEEN 1 AND 2),
	CONSTRAINT "inference_attempt_native_attempt" CHECK ("inference_attempt"."native_attempt" = 1),
	CONSTRAINT "inference_attempt_phase" CHECK ("inference_attempt"."phase" IN ('tool', 'terminal')),
	CONSTRAINT "inference_attempt_wire_hash" CHECK ("inference_attempt"."wire_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_attempt_route_hash" CHECK ("inference_attempt"."route_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_attempt_wire_bytes" CHECK ("inference_attempt"."wire_bytes" BETWEEN 1 AND 32768),
	CONSTRAINT "inference_attempt_activity_id" CHECK (octet_length("inference_attempt"."activity_id") BETWEEN 1 AND 256),
	CONSTRAINT "inference_attempt_reservation_requests" CHECK ("inference_attempt"."reservation_requests" >= 0),
	CONSTRAINT "inference_attempt_reservation_input_tokens" CHECK ("inference_attempt"."reservation_input_tokens" >= 0),
	CONSTRAINT "inference_attempt_reservation_generated_tokens" CHECK ("inference_attempt"."reservation_generated_tokens" >= 0),
	CONSTRAINT "inference_attempt_reservation_background_jobs" CHECK ("inference_attempt"."reservation_background_jobs" >= 0),
	CONSTRAINT "inference_attempt_reservation_microusd" CHECK ("inference_attempt"."reservation_microusd" >= 0),
	CONSTRAINT "inference_attempt_actual_nonnegative" CHECK (
        ("inference_attempt"."actual_requests" IS NULL OR "inference_attempt"."actual_requests" >= 0)
        AND ("inference_attempt"."actual_input_tokens" IS NULL OR "inference_attempt"."actual_input_tokens" >= 0)
        AND ("inference_attempt"."actual_generated_tokens" IS NULL OR "inference_attempt"."actual_generated_tokens" >= 0)
        AND ("inference_attempt"."actual_background_jobs" IS NULL OR "inference_attempt"."actual_background_jobs" >= 0)
        AND ("inference_attempt"."actual_microusd" IS NULL OR "inference_attempt"."actual_microusd" >= 0)
      ),
	CONSTRAINT "inference_attempt_actual_all_or_none" CHECK (
        (
          "inference_attempt"."actual_requests" IS NULL
          AND "inference_attempt"."actual_input_tokens" IS NULL
          AND "inference_attempt"."actual_generated_tokens" IS NULL
          AND "inference_attempt"."actual_background_jobs" IS NULL
          AND "inference_attempt"."actual_microusd" IS NULL
        )
        OR (
          "inference_attempt"."actual_requests" IS NOT NULL
          AND "inference_attempt"."actual_input_tokens" IS NOT NULL
          AND "inference_attempt"."actual_generated_tokens" IS NOT NULL
          AND "inference_attempt"."actual_background_jobs" IS NOT NULL
          AND "inference_attempt"."actual_microusd" IS NOT NULL
        )
      ),
	CONSTRAINT "inference_attempt_outcome" CHECK ("inference_attempt"."outcome" IS NULL OR "inference_attempt"."outcome" IN ('delivered', 'failed-known-usage', 'refused-unsent')),
	CONSTRAINT "inference_attempt_failure_code" CHECK ("inference_attempt"."failure_code" IS NULL OR char_length("inference_attempt"."failure_code") BETWEEN 1 AND 100),
	CONSTRAINT "inference_attempt_reserved" CHECK (
        ("inference_attempt"."state" <> 'reserved')
        OR (
          "inference_attempt"."dispatch_at" IS NULL
          AND "inference_attempt"."dispatch_hash" IS NULL
          AND "inference_attempt"."dispatch_receipt" IS NULL
          AND "inference_attempt"."settled_at" IS NULL
          AND "inference_attempt"."outcome" IS NULL
          AND "inference_attempt"."actual_requests" IS NULL
          AND "inference_attempt"."receipt" IS NULL
          AND "inference_attempt"."receipt_hash" IS NULL
          AND "inference_attempt"."result" IS NULL
          AND "inference_attempt"."result_hash" IS NULL
        )
      ),
	CONSTRAINT "inference_attempt_dispatched" CHECK (
        ("inference_attempt"."state" NOT IN ('dispatched', 'uncertain'))
        OR (
          "inference_attempt"."dispatch_at" IS NOT NULL
          AND "inference_attempt"."dispatch_hash" IS NOT NULL
          AND "inference_attempt"."dispatch_receipt" IS NOT NULL
          AND jsonb_typeof("inference_attempt"."dispatch_receipt") = 'object'
          AND "inference_attempt"."dispatch_hash" ~ '^[a-f0-9]{64}$'
          AND "inference_attempt"."settled_at" IS NULL
          AND "inference_attempt"."outcome" IS NULL
          AND "inference_attempt"."actual_requests" IS NULL
          AND "inference_attempt"."receipt" IS NULL
          AND "inference_attempt"."receipt_hash" IS NULL
          AND "inference_attempt"."result" IS NULL
          AND "inference_attempt"."result_hash" IS NULL
        )
      ),
	CONSTRAINT "inference_attempt_unsent" CHECK (
        ("inference_attempt"."state" <> 'unsent')
        OR (
          "inference_attempt"."dispatch_at" IS NULL
          AND "inference_attempt"."dispatch_hash" IS NULL
          AND "inference_attempt"."dispatch_receipt" IS NULL
          AND "inference_attempt"."settled_at" IS NOT NULL
          AND "inference_attempt"."outcome" = 'refused-unsent'
          AND "inference_attempt"."actual_requests" = 0
          AND "inference_attempt"."actual_input_tokens" = 0
          AND "inference_attempt"."actual_generated_tokens" = 0
          AND "inference_attempt"."actual_background_jobs" = 0
          AND "inference_attempt"."actual_microusd" = 0
          AND "inference_attempt"."receipt" IS NOT NULL
          AND "inference_attempt"."receipt_hash" IS NOT NULL
          AND jsonb_typeof("inference_attempt"."receipt") = 'object'
          AND "inference_attempt"."receipt_hash" ~ '^[a-f0-9]{64}$'
          AND "inference_attempt"."result" IS NULL
          AND "inference_attempt"."result_hash" IS NULL
        )
      ),
	CONSTRAINT "inference_attempt_settled" CHECK (
        ("inference_attempt"."state" <> 'settled')
        OR (
          "inference_attempt"."dispatch_at" IS NOT NULL
          AND "inference_attempt"."dispatch_hash" IS NOT NULL
          AND "inference_attempt"."dispatch_receipt" IS NOT NULL
          AND "inference_attempt"."settled_at" IS NOT NULL
          AND "inference_attempt"."actual_requests" IS NOT NULL
          AND "inference_attempt"."actual_input_tokens" IS NOT NULL
          AND "inference_attempt"."actual_generated_tokens" IS NOT NULL
          AND "inference_attempt"."actual_background_jobs" IS NOT NULL
          AND "inference_attempt"."actual_microusd" IS NOT NULL
          AND "inference_attempt"."actual_requests" = 1
          AND "inference_attempt"."receipt" IS NOT NULL
          AND "inference_attempt"."receipt_hash" IS NOT NULL
          AND jsonb_typeof("inference_attempt"."receipt") = 'object'
          AND "inference_attempt"."receipt_hash" ~ '^[a-f0-9]{64}$'
          AND "inference_attempt"."outcome" IN ('delivered', 'failed-known-usage')
        )
      ),
	CONSTRAINT "inference_attempt_result_delivery" CHECK (
        ("inference_attempt"."outcome" = 'delivered') = (
          "inference_attempt"."result" IS NOT NULL
          AND "inference_attempt"."result_hash" IS NOT NULL
          AND jsonb_typeof("inference_attempt"."result") = 'object'
          AND "inference_attempt"."result_hash" ~ '^[a-f0-9]{64}$'
        )
      ),
	CONSTRAINT "inference_attempt_failure_code_terminal" CHECK (
        ("inference_attempt"."outcome" = 'delivered' AND "inference_attempt"."failure_code" IS NULL)
        OR ("inference_attempt"."outcome" = 'failed-known-usage' AND "inference_attempt"."failure_code" IS NOT NULL)
        OR ("inference_attempt"."outcome" = 'refused-unsent' AND "inference_attempt"."failure_code" IS NULL)
        OR ("inference_attempt"."outcome" IS NULL AND "inference_attempt"."failure_code" IS NULL)
      ),
	CONSTRAINT "inference_attempt_partial_evidence" CHECK ("inference_attempt"."partial_evidence" IS NULL OR jsonb_typeof("inference_attempt"."partial_evidence") = 'object'),
	CONSTRAINT "inference_attempt_conflict_evidence" CHECK ("inference_attempt"."conflict_evidence" IS NULL OR jsonb_typeof("inference_attempt"."conflict_evidence") = 'object')
);
--> statement-breakpoint
CREATE TABLE "inference_generation_claim" (
	"issuer_namespace" text NOT NULL,
	"external_generation_id" "bytea" NOT NULL,
	"legacy_attempt_id" uuid,
	"attempt_id" uuid,
	"observed_at" timestamp (3) with time zone NOT NULL,
	"provenance" jsonb NOT NULL,
	"correlation_hash" text NOT NULL,
	CONSTRAINT "inference_generation_claim_pkey" PRIMARY KEY("issuer_namespace","external_generation_id"),
	CONSTRAINT "inference_generation_claim_legacy_attempt" UNIQUE("legacy_attempt_id"),
	CONSTRAINT "inference_generation_claim_attempt" UNIQUE("attempt_id"),
	CONSTRAINT "inference_generation_claim_issuer_namespace" CHECK ("inference_generation_claim"."issuer_namespace" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_generation_claim_external_generation_id" CHECK (octet_length("inference_generation_claim"."external_generation_id") BETWEEN 1 AND 256),
	CONSTRAINT "inference_generation_claim_owner_xor" CHECK (
        (
          "inference_generation_claim"."legacy_attempt_id" IS NOT NULL
          AND "inference_generation_claim"."attempt_id" IS NULL
        )
        OR (
          "inference_generation_claim"."legacy_attempt_id" IS NULL
          AND "inference_generation_claim"."attempt_id" IS NOT NULL
        )
      ),
	CONSTRAINT "inference_generation_claim_provenance" CHECK (jsonb_typeof("inference_generation_claim"."provenance") = 'object'),
	CONSTRAINT "inference_generation_claim_correlation_hash" CHECK ("inference_generation_claim"."correlation_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "inference_grant_binding" (
	"operation_id" uuid PRIMARY KEY NOT NULL,
	"grant_id" uuid NOT NULL,
	"grant_revision" integer NOT NULL,
	"owner_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"route_id" text NOT NULL,
	"recipe_id" text NOT NULL,
	"story_id" uuid,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"approval_identity" text NOT NULL,
	"approval_hash" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "inference_grant_binding_grant_id_key" UNIQUE("grant_id"),
	CONSTRAINT "inference_grant_binding_grant_revision" CHECK ("inference_grant_binding"."grant_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_grant_binding_purpose" CHECK ("inference_grant_binding"."purpose" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_grant_binding_route_id" CHECK ("inference_grant_binding"."route_id" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_grant_binding_recipe_id" CHECK ("inference_grant_binding"."recipe_id" IN ('direct.v1', 'read-then-result.v1')),
	CONSTRAINT "inference_grant_binding_approval_identity" CHECK (char_length("inference_grant_binding"."approval_identity") BETWEEN 1 AND 200),
	CONSTRAINT "inference_grant_binding_approval_hash" CHECK ("inference_grant_binding"."approval_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "inference_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"grant_id" uuid NOT NULL,
	"grant_revision" integer NOT NULL,
	"story_id" uuid,
	"purpose" text NOT NULL,
	"recipe_id" text NOT NULL,
	"namespace_id" uuid NOT NULL,
	"namespace_name" "bytea" NOT NULL,
	"workflow_id" "bytea" NOT NULL,
	"run_native_id" "bytea" NOT NULL,
	"workflow_type" "bytea" NOT NULL,
	"task_queue" "bytea" NOT NULL,
	"route_id" text NOT NULL,
	"route_revision" integer NOT NULL,
	"price_version" text NOT NULL,
	"route_hash" text NOT NULL,
	"admission_hash" text NOT NULL,
	"plan_hash" text NOT NULL,
	"plan" jsonb NOT NULL,
	"authority_vector" jsonb NOT NULL,
	"platform_id" uuid NOT NULL,
	"platform_revision" integer NOT NULL,
	"deadline" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"state" text NOT NULL,
	"revision" integer NOT NULL,
	"lane_id" text DEFAULT 'primary' NOT NULL,
	"admitted_attempts" integer DEFAULT 0 NOT NULL,
	"dispatched_rounds" integer DEFAULT 0 NOT NULL,
	"envelope_requests" bigint NOT NULL,
	"unallocated_requests" bigint DEFAULT 0 NOT NULL,
	"pending_requests" bigint DEFAULT 0 NOT NULL,
	"actual_requests" bigint DEFAULT 0 NOT NULL,
	"envelope_input_tokens" bigint NOT NULL,
	"unallocated_input_tokens" bigint DEFAULT 0 NOT NULL,
	"pending_input_tokens" bigint DEFAULT 0 NOT NULL,
	"actual_input_tokens" bigint DEFAULT 0 NOT NULL,
	"envelope_generated_tokens" bigint NOT NULL,
	"unallocated_generated_tokens" bigint DEFAULT 0 NOT NULL,
	"pending_generated_tokens" bigint DEFAULT 0 NOT NULL,
	"actual_generated_tokens" bigint DEFAULT 0 NOT NULL,
	"envelope_background_jobs" bigint NOT NULL,
	"unallocated_background_jobs" bigint DEFAULT 0 NOT NULL,
	"pending_background_jobs" bigint DEFAULT 0 NOT NULL,
	"actual_background_jobs" bigint DEFAULT 0 NOT NULL,
	"envelope_microusd" bigint NOT NULL,
	"unallocated_microusd" bigint DEFAULT 0 NOT NULL,
	"pending_microusd" bigint DEFAULT 0 NOT NULL,
	"actual_microusd" bigint DEFAULT 0 NOT NULL,
	"close_receipt" jsonb,
	"close_hash" text,
	"closed_at" timestamp (3) with time zone,
	CONSTRAINT "inference_operation_native_tuple" UNIQUE("namespace_id","workflow_id","run_native_id"),
	CONSTRAINT "inference_operation_state" CHECK ("inference_operation"."state" IN ('open', 'held', 'uncertain', 'closed')),
	CONSTRAINT "inference_operation_grant_revision" CHECK ("inference_operation"."grant_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_operation_route_revision" CHECK ("inference_operation"."route_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_operation_platform_revision" CHECK ("inference_operation"."platform_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_operation_revision" CHECK ("inference_operation"."revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_operation_purpose" CHECK ("inference_operation"."purpose" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_operation_route_id" CHECK ("inference_operation"."route_id" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_operation_recipe_id" CHECK ("inference_operation"."recipe_id" IN ('direct.v1', 'read-then-result.v1')),
	CONSTRAINT "inference_operation_route_hash" CHECK ("inference_operation"."route_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_operation_admission_hash" CHECK ("inference_operation"."admission_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_operation_plan_hash" CHECK ("inference_operation"."plan_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_operation_plan" CHECK (jsonb_typeof("inference_operation"."plan") = 'object'),
	CONSTRAINT "inference_operation_authority_vector" CHECK (
        jsonb_typeof("inference_operation"."authority_vector") = 'object'
        AND "inference_operation"."authority_vector" ? 'schemaVersion'
        AND "inference_operation"."authority_vector"->>'schemaVersion' = '1'
        AND "inference_operation"."authority_vector" ? 'scopes'
        AND jsonb_typeof("inference_operation"."authority_vector"->'scopes') = 'array'
        AND "inference_operation"."authority_vector" ? 'sourceDigest'
      ),
	CONSTRAINT "inference_operation_namespace_name" CHECK (octet_length("inference_operation"."namespace_name") BETWEEN 1 AND 256),
	CONSTRAINT "inference_operation_workflow_id" CHECK (octet_length("inference_operation"."workflow_id") BETWEEN 1 AND 256),
	CONSTRAINT "inference_operation_run_native_id" CHECK (octet_length("inference_operation"."run_native_id") BETWEEN 1 AND 256),
	CONSTRAINT "inference_operation_workflow_type" CHECK (octet_length("inference_operation"."workflow_type") BETWEEN 1 AND 256),
	CONSTRAINT "inference_operation_task_queue" CHECK (octet_length("inference_operation"."task_queue") BETWEEN 1 AND 256),
	CONSTRAINT "inference_operation_admitted_attempts" CHECK ("inference_operation"."admitted_attempts" BETWEEN 0 AND 2),
	CONSTRAINT "inference_operation_dispatched_rounds" CHECK ("inference_operation"."dispatched_rounds" BETWEEN 0 AND 2 AND "inference_operation"."dispatched_rounds" <= "inference_operation"."admitted_attempts"),
	CONSTRAINT "inference_operation_envelope_requests" CHECK ("inference_operation"."envelope_requests" >= 0),
	CONSTRAINT "inference_operation_unallocated_requests" CHECK ("inference_operation"."unallocated_requests" >= 0),
	CONSTRAINT "inference_operation_pending_requests" CHECK ("inference_operation"."pending_requests" >= 0),
	CONSTRAINT "inference_operation_actual_requests" CHECK ("inference_operation"."actual_requests" >= 0),
	CONSTRAINT "inference_operation_envelope_input_tokens" CHECK ("inference_operation"."envelope_input_tokens" >= 0),
	CONSTRAINT "inference_operation_unallocated_input_tokens" CHECK ("inference_operation"."unallocated_input_tokens" >= 0),
	CONSTRAINT "inference_operation_pending_input_tokens" CHECK ("inference_operation"."pending_input_tokens" >= 0),
	CONSTRAINT "inference_operation_actual_input_tokens" CHECK ("inference_operation"."actual_input_tokens" >= 0),
	CONSTRAINT "inference_operation_envelope_generated_tokens" CHECK ("inference_operation"."envelope_generated_tokens" >= 0),
	CONSTRAINT "inference_operation_unallocated_generated_tokens" CHECK ("inference_operation"."unallocated_generated_tokens" >= 0),
	CONSTRAINT "inference_operation_pending_generated_tokens" CHECK ("inference_operation"."pending_generated_tokens" >= 0),
	CONSTRAINT "inference_operation_actual_generated_tokens" CHECK ("inference_operation"."actual_generated_tokens" >= 0),
	CONSTRAINT "inference_operation_envelope_background_jobs" CHECK ("inference_operation"."envelope_background_jobs" >= 0),
	CONSTRAINT "inference_operation_unallocated_background_jobs" CHECK ("inference_operation"."unallocated_background_jobs" >= 0),
	CONSTRAINT "inference_operation_pending_background_jobs" CHECK ("inference_operation"."pending_background_jobs" >= 0),
	CONSTRAINT "inference_operation_actual_background_jobs" CHECK ("inference_operation"."actual_background_jobs" >= 0),
	CONSTRAINT "inference_operation_envelope_microusd" CHECK ("inference_operation"."envelope_microusd" >= 0),
	CONSTRAINT "inference_operation_unallocated_microusd" CHECK ("inference_operation"."unallocated_microusd" >= 0),
	CONSTRAINT "inference_operation_pending_microusd" CHECK ("inference_operation"."pending_microusd" >= 0),
	CONSTRAINT "inference_operation_actual_microusd" CHECK ("inference_operation"."actual_microusd" >= 0),
	CONSTRAINT "inference_operation_open_envelope" CHECK (
        ("inference_operation"."state" <> 'open')
        OR (
          "inference_operation"."envelope_requests"::numeric = "inference_operation"."actual_requests"::numeric + "inference_operation"."unallocated_requests"::numeric + "inference_operation"."pending_requests"::numeric
          AND "inference_operation"."envelope_input_tokens"::numeric = "inference_operation"."actual_input_tokens"::numeric + "inference_operation"."unallocated_input_tokens"::numeric + "inference_operation"."pending_input_tokens"::numeric
          AND "inference_operation"."envelope_generated_tokens"::numeric = "inference_operation"."actual_generated_tokens"::numeric + "inference_operation"."unallocated_generated_tokens"::numeric + "inference_operation"."pending_generated_tokens"::numeric
          AND "inference_operation"."envelope_background_jobs"::numeric = "inference_operation"."actual_background_jobs"::numeric + "inference_operation"."unallocated_background_jobs"::numeric + "inference_operation"."pending_background_jobs"::numeric
          AND "inference_operation"."envelope_microusd"::numeric = "inference_operation"."actual_microusd"::numeric + "inference_operation"."unallocated_microusd"::numeric + "inference_operation"."pending_microusd"::numeric
        )
      ),
	CONSTRAINT "inference_operation_open_requests" CHECK (
        ("inference_operation"."state" <> 'open')
        OR (
          "inference_operation"."actual_requests" = "inference_operation"."dispatched_rounds"
          AND "inference_operation"."pending_requests" IN (0, 1)
        )
      ),
	CONSTRAINT "inference_operation_closed" CHECK (
        ("inference_operation"."state" = 'closed') = (
          "inference_operation"."close_receipt" IS NOT NULL
          AND "inference_operation"."close_hash" IS NOT NULL
          AND "inference_operation"."closed_at" IS NOT NULL
          AND jsonb_typeof("inference_operation"."close_receipt") = 'object'
          AND "inference_operation"."close_hash" ~ '^[a-f0-9]{64}$'
          AND "inference_operation"."unallocated_requests" = 0
          AND "inference_operation"."pending_requests" = 0
          AND "inference_operation"."unallocated_input_tokens" = 0
          AND "inference_operation"."pending_input_tokens" = 0
          AND "inference_operation"."unallocated_generated_tokens" = 0
          AND "inference_operation"."pending_generated_tokens" = 0
          AND "inference_operation"."unallocated_background_jobs" = 0
          AND "inference_operation"."pending_background_jobs" = 0
          AND "inference_operation"."unallocated_microusd" = 0
          AND "inference_operation"."pending_microusd" = 0
        )
      )
);
--> statement-breakpoint
CREATE TABLE "inference_operation_window" (
	"operation_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"scope_key" text NOT NULL,
	"budget_id" text NOT NULL,
	"definition_revision" integer NOT NULL,
	"metric" text NOT NULL,
	"metric_version" integer DEFAULT 1 NOT NULL,
	"unit" text NOT NULL,
	"definition" jsonb NOT NULL,
	"definition_hash" text NOT NULL,
	"envelope_quantity" bigint NOT NULL,
	"unallocated_quantity" bigint NOT NULL,
	"pending_quantity" bigint NOT NULL,
	"actual_quantity" bigint NOT NULL,
	"released_quantity" bigint DEFAULT 0 NOT NULL,
	"revision" integer NOT NULL,
	CONSTRAINT "inference_operation_window_pkey" PRIMARY KEY("operation_id","scope","scope_key","budget_id"),
	CONSTRAINT "inference_operation_window_scope" CHECK ("inference_operation_window"."scope" IN ('platform', 'account', 'story')),
	CONSTRAINT "inference_operation_window_scope_key" CHECK (
  (
    ("inference_operation_window"."scope" = 'platform' AND "inference_operation_window"."scope_key" = 'platform')
    OR (
      "inference_operation_window"."scope" IN ('account', 'story')
      AND "inference_operation_window"."scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  )
),
	CONSTRAINT "inference_operation_window_budget_id" CHECK ("inference_operation_window"."budget_id" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_operation_window_definition_revision" CHECK ("inference_operation_window"."definition_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_operation_window_metric" CHECK (
  "inference_operation_window"."metric" IN (
    'requests',
    'input_tokens',
    'generated_tokens',
    'microusd',
    'background_jobs'
  )
),
	CONSTRAINT "inference_operation_window_metric_version" CHECK ("inference_operation_window"."metric_version" = 1),
	CONSTRAINT "inference_operation_window_unit" CHECK (
  "inference_operation_window"."unit" IN ('count', 'token', 'microusd', 'job')
),
	CONSTRAINT "inference_operation_window_metric_unit" CHECK (
  (
    ("inference_operation_window"."metric" = 'requests' AND "inference_operation_window"."unit" = 'count')
    OR ("inference_operation_window"."metric" = 'input_tokens' AND "inference_operation_window"."unit" = 'token')
    OR ("inference_operation_window"."metric" = 'generated_tokens' AND "inference_operation_window"."unit" = 'token')
    OR ("inference_operation_window"."metric" = 'microusd' AND "inference_operation_window"."unit" = 'microusd')
    OR ("inference_operation_window"."metric" = 'background_jobs' AND "inference_operation_window"."unit" = 'job')
  )
),
	CONSTRAINT "inference_operation_window_definition" CHECK (jsonb_typeof("inference_operation_window"."definition") = 'object'),
	CONSTRAINT "inference_operation_window_definition_hash" CHECK ("inference_operation_window"."definition_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "inference_operation_window_envelope_quantity" CHECK ("inference_operation_window"."envelope_quantity" >= 0),
	CONSTRAINT "inference_operation_window_unallocated_quantity" CHECK ("inference_operation_window"."unallocated_quantity" >= 0),
	CONSTRAINT "inference_operation_window_pending_quantity" CHECK ("inference_operation_window"."pending_quantity" >= 0),
	CONSTRAINT "inference_operation_window_actual_quantity" CHECK ("inference_operation_window"."actual_quantity" >= 0),
	CONSTRAINT "inference_operation_window_released_quantity" CHECK ("inference_operation_window"."released_quantity" >= 0),
	CONSTRAINT "inference_operation_window_revision" CHECK ("inference_operation_window"."revision" BETWEEN 1 AND 1000000)
);
--> statement-breakpoint
CREATE TABLE "inference_paid_lane" (
	"id" text PRIMARY KEY NOT NULL,
	"mode" text DEFAULT 'disabled' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"stopped" boolean DEFAULT true NOT NULL,
	"activation_receipt" jsonb,
	"updated_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "inference_paid_lane_id" CHECK ("inference_paid_lane"."id" = 'primary'),
	CONSTRAINT "inference_paid_lane_mode" CHECK ("inference_paid_lane"."mode" IN ('disabled', 'legacy-retained', 'new-exclusive')),
	CONSTRAINT "inference_paid_lane_revision" CHECK ("inference_paid_lane"."revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_paid_lane_activation_receipt" CHECK ("inference_paid_lane"."activation_receipt" IS NULL OR jsonb_typeof("inference_paid_lane"."activation_receipt") = 'object'),
	CONSTRAINT "inference_paid_lane_new_exclusive_receipt" CHECK ("inference_paid_lane"."mode" <> 'new-exclusive' OR "inference_paid_lane"."activation_receipt" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "inference_usage_allocation" (
	"attempt_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"scope_key" text NOT NULL,
	"budget_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"definition_revision" integer NOT NULL,
	"metric" text NOT NULL,
	"metric_version" integer DEFAULT 1 NOT NULL,
	"unit" text NOT NULL,
	"reserved_quantity" bigint NOT NULL,
	"actual_quantity" bigint,
	"state" text NOT NULL,
	"dispatch_at" timestamp (3) with time zone,
	"settled_at" timestamp (3) with time zone,
	CONSTRAINT "inference_usage_allocation_pkey" PRIMARY KEY("attempt_id","scope","scope_key","budget_id"),
	CONSTRAINT "inference_usage_allocation_scope" CHECK ("inference_usage_allocation"."scope" IN ('platform', 'account', 'story')),
	CONSTRAINT "inference_usage_allocation_scope_key" CHECK (
  (
    ("inference_usage_allocation"."scope" = 'platform' AND "inference_usage_allocation"."scope_key" = 'platform')
    OR (
      "inference_usage_allocation"."scope" IN ('account', 'story')
      AND "inference_usage_allocation"."scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  )
),
	CONSTRAINT "inference_usage_allocation_budget_id" CHECK ("inference_usage_allocation"."budget_id" ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'),
	CONSTRAINT "inference_usage_allocation_definition_revision" CHECK ("inference_usage_allocation"."definition_revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "inference_usage_allocation_metric" CHECK (
  "inference_usage_allocation"."metric" IN (
    'requests',
    'input_tokens',
    'generated_tokens',
    'microusd',
    'background_jobs'
  )
),
	CONSTRAINT "inference_usage_allocation_metric_version" CHECK ("inference_usage_allocation"."metric_version" = 1),
	CONSTRAINT "inference_usage_allocation_unit" CHECK (
  "inference_usage_allocation"."unit" IN ('count', 'token', 'microusd', 'job')
),
	CONSTRAINT "inference_usage_allocation_metric_unit" CHECK (
  (
    ("inference_usage_allocation"."metric" = 'requests' AND "inference_usage_allocation"."unit" = 'count')
    OR ("inference_usage_allocation"."metric" = 'input_tokens' AND "inference_usage_allocation"."unit" = 'token')
    OR ("inference_usage_allocation"."metric" = 'generated_tokens' AND "inference_usage_allocation"."unit" = 'token')
    OR ("inference_usage_allocation"."metric" = 'microusd' AND "inference_usage_allocation"."unit" = 'microusd')
    OR ("inference_usage_allocation"."metric" = 'background_jobs' AND "inference_usage_allocation"."unit" = 'job')
  )
),
	CONSTRAINT "inference_usage_allocation_reserved_quantity" CHECK ("inference_usage_allocation"."reserved_quantity" >= 0),
	CONSTRAINT "inference_usage_allocation_actual_nonnegative" CHECK ("inference_usage_allocation"."actual_quantity" IS NULL OR "inference_usage_allocation"."actual_quantity" >= 0),
	CONSTRAINT "inference_usage_allocation_state" CHECK ("inference_usage_allocation"."state" IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')),
	CONSTRAINT "inference_usage_allocation_reserved" CHECK (
        ("inference_usage_allocation"."state" <> 'reserved')
        OR (
          "inference_usage_allocation"."dispatch_at" IS NULL
          AND "inference_usage_allocation"."settled_at" IS NULL
          AND "inference_usage_allocation"."actual_quantity" IS NULL
        )
      ),
	CONSTRAINT "inference_usage_allocation_dispatched" CHECK (
        ("inference_usage_allocation"."state" NOT IN ('dispatched', 'uncertain'))
        OR (
          "inference_usage_allocation"."dispatch_at" IS NOT NULL
          AND "inference_usage_allocation"."settled_at" IS NULL
          AND "inference_usage_allocation"."actual_quantity" IS NULL
        )
      ),
	CONSTRAINT "inference_usage_allocation_unsent" CHECK (
        ("inference_usage_allocation"."state" <> 'unsent')
        OR (
          "inference_usage_allocation"."dispatch_at" IS NULL
          AND "inference_usage_allocation"."settled_at" IS NOT NULL
          AND "inference_usage_allocation"."actual_quantity" = 0
        )
      ),
	CONSTRAINT "inference_usage_allocation_settled" CHECK (
        ("inference_usage_allocation"."state" <> 'settled')
        OR (
          "inference_usage_allocation"."dispatch_at" IS NOT NULL
          AND "inference_usage_allocation"."settled_at" IS NOT NULL
          AND "inference_usage_allocation"."actual_quantity" IS NOT NULL
        )
      )
);
--> statement-breakpoint
CREATE TABLE "usage_budget_scope_current" (
	"scope" text NOT NULL,
	"scope_key" text NOT NULL,
	"revision" integer NOT NULL,
	CONSTRAINT "usage_budget_scope_current_pkey" PRIMARY KEY("scope","scope_key"),
	CONSTRAINT "usage_budget_scope_current_scope" CHECK ("usage_budget_scope_current"."scope" IN ('platform', 'account', 'story')),
	CONSTRAINT "usage_budget_scope_current_revision" CHECK ("usage_budget_scope_current"."revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "usage_budget_scope_current_scope_key" CHECK (
        (
          ("usage_budget_scope_current"."scope" = 'platform' AND "usage_budget_scope_current"."scope_key" = 'platform')
          OR (
            "usage_budget_scope_current"."scope" IN ('account', 'story')
            AND "usage_budget_scope_current"."scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      )
);
--> statement-breakpoint
CREATE TABLE "usage_budget_scope_revision" (
	"scope" text NOT NULL,
	"scope_key" text NOT NULL,
	"revision" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"snapshot_hash" text NOT NULL,
	"effective_at" timestamp (3) with time zone NOT NULL,
	"operator_role" text NOT NULL,
	"publication_receipt" jsonb NOT NULL,
	CONSTRAINT "usage_budget_scope_revision_pkey" PRIMARY KEY("scope","scope_key","revision"),
	CONSTRAINT "usage_budget_scope_revision_scope" CHECK ("usage_budget_scope_revision"."scope" IN ('platform', 'account', 'story')),
	CONSTRAINT "usage_budget_scope_revision_revision" CHECK ("usage_budget_scope_revision"."revision" BETWEEN 1 AND 1000000),
	CONSTRAINT "usage_budget_scope_revision_scope_key" CHECK (
        (
          ("usage_budget_scope_revision"."scope" = 'platform' AND "usage_budget_scope_revision"."scope_key" = 'platform')
          OR (
            "usage_budget_scope_revision"."scope" IN ('account', 'story')
            AND "usage_budget_scope_revision"."scope_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      ),
	CONSTRAINT "usage_budget_scope_revision_snapshot_hash" CHECK ("usage_budget_scope_revision"."snapshot_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "usage_budget_scope_revision_snapshot" CHECK (
        jsonb_typeof("usage_budget_scope_revision"."snapshot") = 'object'
        AND "usage_budget_scope_revision"."snapshot" ? 'schemaVersion'
        AND "usage_budget_scope_revision"."snapshot"->>'schemaVersion' = '1'
        AND "usage_budget_scope_revision"."snapshot" ? 'scope'
        AND "usage_budget_scope_revision"."snapshot"->>'scope' = "usage_budget_scope_revision"."scope"
        AND "usage_budget_scope_revision"."snapshot" ? 'scopeKey'
        AND "usage_budget_scope_revision"."snapshot"->>'scopeKey' = "usage_budget_scope_revision"."scope_key"
        AND "usage_budget_scope_revision"."snapshot" ? 'revision'
        AND ("usage_budget_scope_revision"."snapshot"->>'revision')::integer = "usage_budget_scope_revision"."revision"
        AND "usage_budget_scope_revision"."snapshot" ? 'definitions'
        AND jsonb_typeof("usage_budget_scope_revision"."snapshot"->'definitions') = 'array'
        AND jsonb_array_length("usage_budget_scope_revision"."snapshot"->'definitions') <= 20
        AND "usage_budget_scope_revision"."snapshot" ? 'retired'
        AND jsonb_typeof("usage_budget_scope_revision"."snapshot"->'retired') = 'array'
        AND jsonb_array_length("usage_budget_scope_revision"."snapshot"->'retired') <= 100
      ),
	CONSTRAINT "usage_budget_scope_revision_operator_role" CHECK (char_length("usage_budget_scope_revision"."operator_role") BETWEEN 1 AND 200),
	CONSTRAINT "usage_budget_scope_revision_publication_receipt" CHECK (jsonb_typeof("usage_budget_scope_revision"."publication_receipt") = 'object')
);
--> statement-breakpoint
ALTER TABLE "inference_attempt" ADD CONSTRAINT "inference_attempt_operation_id_inference_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."inference_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_generation_claim" ADD CONSTRAINT "inference_generation_claim_legacy_attempt_id_storyteller_attempt_id_fk" FOREIGN KEY ("legacy_attempt_id") REFERENCES "public"."storyteller_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_generation_claim" ADD CONSTRAINT "inference_generation_claim_attempt_id_inference_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."inference_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_grant_binding" ADD CONSTRAINT "inference_grant_binding_grant_id_storyteller_current_owner_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."storyteller_current_owner_grant"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_grant_binding" ADD CONSTRAINT "inference_grant_binding_account_id_storyteller_funding_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."storyteller_funding"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_grant_binding" ADD CONSTRAINT "inference_grant_binding_story_id_story_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_grant_binding" ADD CONSTRAINT "inference_grant_binding_run_account_fk" FOREIGN KEY ("run_id","account_id") REFERENCES "public"."storyteller_run"("id","account_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_id_inference_grant_binding_operation_id_fk" FOREIGN KEY ("id") REFERENCES "public"."inference_grant_binding"("operation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_account_id_storyteller_funding_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."storyteller_funding"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_grant_id_storyteller_current_owner_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."storyteller_current_owner_grant"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_story_id_story_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_platform_id_storyteller_current_platform_policy_id_fk" FOREIGN KEY ("platform_id") REFERENCES "public"."storyteller_current_platform_policy"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_lane_id_inference_paid_lane_id_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."inference_paid_lane"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation" ADD CONSTRAINT "inference_operation_run_account_fk" FOREIGN KEY ("run_id","account_id") REFERENCES "public"."storyteller_run"("id","account_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_operation_window" ADD CONSTRAINT "inference_operation_window_operation_id_inference_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."inference_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_usage_allocation" ADD CONSTRAINT "inference_usage_allocation_attempt_id_inference_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."inference_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_usage_allocation" ADD CONSTRAINT "inference_usage_allocation_window_fk" FOREIGN KEY ("operation_id","scope","scope_key","budget_id") REFERENCES "public"."inference_operation_window"("operation_id","scope","scope_key","budget_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inference_usage_allocation" ADD CONSTRAINT "inference_usage_allocation_attempt_operation_fk" FOREIGN KEY ("attempt_id","operation_id") REFERENCES "public"."inference_attempt"("id","operation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_budget_scope_current" ADD CONSTRAINT "usage_budget_scope_current_revision_fk" FOREIGN KEY ("scope","scope_key","revision") REFERENCES "public"."usage_budget_scope_revision"("scope","scope_key","revision") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inference_attempt_outstanding" ON "inference_attempt" USING btree ("operation_id") WHERE "inference_attempt"."state" IN ('reserved', 'dispatched', 'uncertain');--> statement-breakpoint
CREATE UNIQUE INDEX "inference_operation_lane_active" ON "inference_operation" USING btree ("lane_id") WHERE "inference_operation"."state" IN ('open', 'held', 'uncertain');--> statement-breakpoint
CREATE INDEX "inference_operation_account_run_state" ON "inference_operation" USING btree ("account_id","run_id","state");--> statement-breakpoint
CREATE INDEX "inference_usage_allocation_scope_dispatch" ON "inference_usage_allocation" USING btree ("scope","scope_key","budget_id","dispatch_at");--> statement-breakpoint
CREATE INDEX "inference_usage_allocation_attempt_operation" ON "inference_usage_allocation" USING btree ("attempt_id","operation_id");
--> statement-breakpoint
INSERT INTO "inference_paid_lane" ("id", "mode", "revision", "stopped", "activation_receipt") VALUES ('primary', 'disabled', 1, true, NULL);