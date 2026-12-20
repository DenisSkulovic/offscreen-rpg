CREATE TABLE "stored_text" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"byte_length" integer NOT NULL,
	"encoding" text NOT NULL,
	"base_id" uuid,
	"depth" smallint NOT NULL,
	"chain_bytes" integer NOT NULL,
	"payload" "bytea",
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stored_text_scope_id_id_key" UNIQUE("scope_id","id"),
	CONSTRAINT "stored_text_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "stored_text_byte_length_check" CHECK (byte_length between 0 and 8388608),
	CONSTRAINT "stored_text_encoding_check" CHECK (encoding in ('raw', 'zstd', 'zstd-delta')),
	CONSTRAINT "stored_text_depth_check" CHECK (depth between 0 and 32),
	CONSTRAINT "stored_text_chain_bytes_check" CHECK (chain_bytes >= 0),
	CONSTRAINT "stored_text_erased_payload_check" CHECK ((payload is null) = (erased_at is not null)),
	CONSTRAINT "stored_text_delta_base_check" CHECK (erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)),
	CONSTRAINT "stored_text_root_depth_check" CHECK (erased_at is not null or base_id is not null or depth = 0)
);
--> statement-breakpoint
CREATE TABLE "text_scope" (
	"id" uuid PRIMARY KEY NOT NULL,
	"erased_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "stored_text" ADD CONSTRAINT "stored_text_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "public"."text_scope"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stored_text" ADD CONSTRAINT "stored_text_base_fkey" FOREIGN KEY ("scope_id","base_id") REFERENCES "public"."stored_text"("scope_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stored_text_base_idx" ON "stored_text" USING btree ("scope_id","base_id") WHERE base_id is not null;--> statement-breakpoint
CREATE INDEX "stored_text_digest_idx" ON "stored_text" USING btree ("scope_id","digest") WHERE erased_at is null;--> statement-breakpoint
ALTER TABLE "stored_text" ALTER COLUMN "payload" SET STORAGE EXTERNAL;--> statement-breakpoint
-- The runtime role never deletes or truncates a scope or a text, and changes only the frame columns of a
-- text and the erasure mark of a scope; the guards below narrow even those to erasure.
REVOKE ALL ON TABLE "public"."text_scope", "public"."stored_text" FROM "game_runtime";--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE "public"."text_scope", "public"."stored_text" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("erased_at") ON TABLE "public"."text_scope" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("encoding", "base_id", "depth", "chain_bytes", "payload", "erased_at") ON TABLE "public"."stored_text" TO "game_runtime";--> statement-breakpoint
-- Guards, whatever role issues the statement. A live text changes only by erasure; an erased text, and a
-- scope's erasure mark once set, never change; a live text is never inserted into an erased scope.
CREATE FUNCTION "public"."stored_text_guard_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.erased_at IS NULL
		AND NEW.erased_at IS NOT NULL
		AND NEW.payload IS NULL
		AND NEW.base_id IS NULL
		AND NEW.id = OLD.id
		AND NEW.scope_id = OLD.scope_id
		AND NEW.digest = OLD.digest
		AND NEW.byte_length = OLD.byte_length
		AND NEW.encoding = OLD.encoding
		AND NEW.depth = OLD.depth
		AND NEW.chain_bytes = OLD.chain_bytes
		AND NEW.created_at = OLD.created_at THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'stored_text admits only the erasure of a live text';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."text_scope_guard_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL AND NEW.id = OLD.id THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'text_scope admits only the erasure of a live scope';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."stored_text_guard_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	scope_erased_at timestamptz;
BEGIN
	-- FOR SHARE conflicts with the row lock of a scope's erasure, so a live insert and an erasure of its
	-- scope serialize on this row even when the writer holds no other lock. Writers do not block each other.
	SELECT erased_at INTO scope_erased_at FROM "public"."text_scope" WHERE id = NEW.scope_id FOR SHARE;
	IF scope_erased_at IS NOT NULL AND NEW.erased_at IS NULL THEN
		RAISE EXCEPTION 'a live text cannot be stored in an erased scope';
	END IF;
	RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "stored_text_guard_update" BEFORE UPDATE ON "public"."stored_text" FOR EACH ROW EXECUTE FUNCTION "public"."stored_text_guard_update"();--> statement-breakpoint
CREATE TRIGGER "text_scope_guard_update" BEFORE UPDATE ON "public"."text_scope" FOR EACH ROW EXECUTE FUNCTION "public"."text_scope_guard_update"();--> statement-breakpoint
CREATE TRIGGER "stored_text_guard_insert" BEFORE INSERT ON "public"."stored_text" FOR EACH ROW EXECUTE FUNCTION "public"."stored_text_guard_insert"();
