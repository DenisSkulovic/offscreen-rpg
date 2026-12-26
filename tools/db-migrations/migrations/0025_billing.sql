CREATE SEQUENCE "public"."billing_sync_ticket" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "billing_customer" (
	"user_id" text PRIMARY KEY NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"livemode" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"synced_at" timestamp with time zone,
	CONSTRAINT "billing_customer_stripe_customer_id_unique" UNIQUE("stripe_customer_id"),
	CONSTRAINT "billing_customer_livemode_check" CHECK ("billing_customer"."livemode" = false)
);
--> statement-breakpoint
CREATE TABLE "billing_event" (
	"stripe_event_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"object_id" text,
	"livemode" boolean DEFAULT false NOT NULL,
	"stripe_created_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_error" text,
	"processed_at" timestamp with time zone,
	"outcome" text,
	CONSTRAINT "billing_event_livemode_check" CHECK ("billing_event"."livemode" = false)
);
--> statement-breakpoint
CREATE TABLE "billing_invoice" (
	"stripe_invoice_id" text PRIMARY KEY NOT NULL,
	"stripe_subscription_id" text,
	"user_id" text NOT NULL,
	"status" text,
	"amount_due" bigint NOT NULL,
	"amount_paid" bigint NOT NULL,
	"currency" text NOT NULL,
	"livemode" boolean DEFAULT false NOT NULL,
	"sync_ticket" bigint NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_invoice_livemode_check" CHECK ("billing_invoice"."livemode" = false)
);
--> statement-breakpoint
CREATE TABLE "billing_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"state" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request" jsonb NOT NULL,
	"stripe_object_id" text,
	"url" text,
	"expires_at" timestamp with time zone,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_operation_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "billing_operation_kind_check" CHECK ("billing_operation"."kind" in ('customer', 'checkout')),
	CONSTRAINT "billing_operation_state_check" CHECK ("billing_operation"."state" in ('pending', 'open', 'succeeded', 'failed', 'expired', 'abandoned'))
);
--> statement-breakpoint
CREATE TABLE "billing_subscription" (
	"stripe_subscription_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"stripe_price_id" text,
	"offer_id" text,
	"status" text NOT NULL,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean NOT NULL,
	"ended_at" timestamp with time zone,
	"latest_invoice_id" text,
	"livemode" boolean DEFAULT false NOT NULL,
	"sync_ticket" bigint NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscription_livemode_check" CHECK ("billing_subscription"."livemode" = false)
);
--> statement-breakpoint
ALTER TABLE "billing_subscription" ADD CONSTRAINT "billing_subscription_customer_fkey" FOREIGN KEY ("stripe_customer_id") REFERENCES "public"."billing_customer"("stripe_customer_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_event_unprocessed_idx" ON "billing_event" USING btree ("last_attempt_at") WHERE processed_at is null;--> statement-breakpoint
CREATE INDEX "billing_invoice_user_idx" ON "billing_invoice" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_operation_in_flight_key" ON "billing_operation" USING btree ("user_id","kind") WHERE state in ('pending', 'open');--> statement-breakpoint
CREATE INDEX "billing_operation_state_idx" ON "billing_operation" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "billing_subscription_user_idx" ON "billing_subscription" USING btree ("user_id");