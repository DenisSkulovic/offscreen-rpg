ALTER TABLE "usage_operation" ADD COLUMN "run_binding_version" smallint;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "run_namespace" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "run_workflow_id" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "run_bound_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_run_binding_shape_check" CHECK (("usage_operation"."run_binding_version" is null and "usage_operation"."run_namespace" is null and "usage_operation"."run_workflow_id" is null and "usage_operation"."run_id" is null and "usage_operation"."run_bound_at" is null)
        or ("usage_operation"."run_binding_version" = 1 and "usage_operation"."run_bound_at" is not null
          and "usage_operation"."run_namespace" is not null and octet_length("usage_operation"."run_namespace") between 1 and 256
          and "usage_operation"."run_workflow_id" is not null and octet_length("usage_operation"."run_workflow_id") between 1 and 256
          and "usage_operation"."run_id" is not null and octet_length("usage_operation"."run_id") between 1 and 256));