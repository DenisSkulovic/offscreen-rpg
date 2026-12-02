CREATE TABLE "narrative_campaign" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text COLLATE "C" NOT NULL,
	"opening_operation_id" uuid NOT NULL,
	"profile" text COLLATE "C" NOT NULL,
	"head_scene_id" uuid,
	"head_sequence" integer,
	"active_operation_id" uuid,
	"view_version" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "narrative_campaign_owner_id_uq" UNIQUE("owner_id","id"),
	CONSTRAINT "narrative_campaign_opening_operation_uq" UNIQUE("opening_operation_id"),
	CONSTRAINT "narrative_campaign_owner_ck" CHECK ((octet_length("narrative_campaign"."owner_id") BETWEEN 1 AND 256)),
	CONSTRAINT "narrative_campaign_uuid_ck" CHECK ((substr(("narrative_campaign"."id")::text, 15, 1) = '4' AND substr(("narrative_campaign"."id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_campaign"."opening_operation_id")::text, 15, 1) = '4' AND substr(("narrative_campaign"."opening_operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (("narrative_campaign"."head_scene_id" IS NULL) OR ("narrative_campaign"."head_scene_id" IS NOT NULL AND (substr(("narrative_campaign"."head_scene_id")::text, 15, 1) = '4' AND substr(("narrative_campaign"."head_scene_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("narrative_campaign"."active_operation_id" IS NULL) OR ("narrative_campaign"."active_operation_id" IS NOT NULL AND (substr(("narrative_campaign"."active_operation_id")::text, 15, 1) = '4' AND substr(("narrative_campaign"."active_operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))))),
	CONSTRAINT "narrative_campaign_profile_ck" CHECK ("narrative_campaign"."profile" = 'narrative.v1'),
	CONSTRAINT "narrative_campaign_head_pair_ck" CHECK ((("narrative_campaign"."head_scene_id" IS NULL AND "narrative_campaign"."head_sequence" IS NULL) OR ("narrative_campaign"."head_scene_id" IS NOT NULL AND "narrative_campaign"."head_sequence" IS NOT NULL))),
	CONSTRAINT "narrative_campaign_head_sequence_ck" CHECK ((("narrative_campaign"."head_sequence" IS NULL) OR ("narrative_campaign"."head_sequence" IS NOT NULL AND ("narrative_campaign"."head_sequence" BETWEEN 1 AND 2048)))),
	CONSTRAINT "narrative_campaign_view_version_ck" CHECK (("narrative_campaign"."view_version" BETWEEN 1 AND 2147483647))
);
--> statement-breakpoint
CREATE TABLE "narrative_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text COLLATE "C" NOT NULL,
	"client_key" uuid NOT NULL,
	"kind" text COLLATE "C" NOT NULL,
	"reserved_campaign_id" uuid NOT NULL,
	"campaign_id" uuid,
	"mission_id" uuid NOT NULL,
	"reserved_scene_id" uuid NOT NULL,
	"base_sequence" integer NOT NULL,
	"base_scene_id" uuid,
	"base_offer_id" uuid,
	"selected_choice_id" uuid,
	"request_canonical" text COLLATE "C" NOT NULL,
	"request_sha" text COLLATE "C" NOT NULL,
	"setup_canonical" text COLLATE "C" NOT NULL,
	"setup_sha" text COLLATE "C" NOT NULL,
	"capture_canonical" text COLLATE "C",
	"capture_sha" text COLLATE "C",
	"permission_epoch" integer NOT NULL,
	"phase" text COLLATE "C" NOT NULL,
	"obstruction" text COLLATE "C",
	"reason" text COLLATE "C",
	"version" integer NOT NULL,
	"last_mark_canonical" text COLLATE "C",
	"last_mark_sha" text COLLATE "C",
	"result_canonical" text COLLATE "C",
	"result_sha" text COLLATE "C",
	"published_scene_id" uuid,
	"published_sequence" integer,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "narrative_operation_owner_key_uq" UNIQUE("owner_id","client_key"),
	CONSTRAINT "narrative_operation_mission_uq" UNIQUE("mission_id"),
	CONSTRAINT "narrative_operation_reserved_scene_uq" UNIQUE("reserved_scene_id"),
	CONSTRAINT "narrative_operation_owner_id_uq" UNIQUE("owner_id","id"),
	CONSTRAINT "narrative_operation_campaign_id_uq" UNIQUE("campaign_id","id"),
	CONSTRAINT "narrative_operation_campaign_base_uq" UNIQUE("campaign_id","base_sequence"),
	CONSTRAINT "narrative_operation_owner_ck" CHECK ((octet_length("narrative_operation"."owner_id") BETWEEN 1 AND 256)),
	CONSTRAINT "narrative_operation_uuid_ck" CHECK ((substr(("narrative_operation"."id")::text, 15, 1) = '4' AND substr(("narrative_operation"."id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_operation"."client_key")::text, 15, 1) = '4' AND substr(("narrative_operation"."client_key")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_operation"."reserved_campaign_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."reserved_campaign_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_operation"."mission_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."mission_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_operation"."reserved_scene_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."reserved_scene_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (("narrative_operation"."campaign_id" IS NULL) OR ("narrative_operation"."campaign_id" IS NOT NULL AND (substr(("narrative_operation"."campaign_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."campaign_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("narrative_operation"."base_scene_id" IS NULL) OR ("narrative_operation"."base_scene_id" IS NOT NULL AND (substr(("narrative_operation"."base_scene_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."base_scene_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("narrative_operation"."base_offer_id" IS NULL) OR ("narrative_operation"."base_offer_id" IS NOT NULL AND (substr(("narrative_operation"."base_offer_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."base_offer_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("narrative_operation"."selected_choice_id" IS NULL) OR ("narrative_operation"."selected_choice_id" IS NOT NULL AND (substr(("narrative_operation"."selected_choice_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."selected_choice_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("narrative_operation"."published_scene_id" IS NULL) OR ("narrative_operation"."published_scene_id" IS NOT NULL AND (substr(("narrative_operation"."published_scene_id")::text, 15, 1) = '4' AND substr(("narrative_operation"."published_scene_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))))),
	CONSTRAINT "narrative_operation_kind_ck" CHECK (("narrative_operation"."kind" IN ('opening', 'decision'))),
	CONSTRAINT "narrative_operation_phase_ck" CHECK (("narrative_operation"."phase" IN ('opening-preparing', 'admitted', 'running', 'result-ready', 'published', 'rejected'))),
	CONSTRAINT "narrative_operation_base_sequence_ck" CHECK (("narrative_operation"."base_sequence" BETWEEN 0 AND 2047)),
	CONSTRAINT "narrative_operation_epoch_ck" CHECK (("narrative_operation"."permission_epoch" BETWEEN 1 AND 2147483647)),
	CONSTRAINT "narrative_operation_version_ck" CHECK (("narrative_operation"."version" BETWEEN 1 AND 2147483647)),
	CONSTRAINT "narrative_operation_published_sequence_ck" CHECK ((("narrative_operation"."published_sequence" IS NULL) OR ("narrative_operation"."published_sequence" IS NOT NULL AND ("narrative_operation"."published_sequence" BETWEEN 1 AND 2048)))),
	CONSTRAINT "narrative_operation_request_ck" CHECK ((octet_length("narrative_operation"."request_canonical") BETWEEN 1 AND 196608) AND ("narrative_operation"."request_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "narrative_operation_setup_ck" CHECK ((octet_length("narrative_operation"."setup_canonical") BETWEEN 1 AND 524288) AND ("narrative_operation"."setup_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "narrative_operation_capture_ck" CHECK ((("narrative_operation"."capture_canonical" IS NULL AND "narrative_operation"."capture_sha" IS NULL) OR ("narrative_operation"."capture_canonical" IS NOT NULL AND "narrative_operation"."capture_sha" IS NOT NULL AND (octet_length("narrative_operation"."capture_canonical") BETWEEN 1 AND 65536) AND ("narrative_operation"."capture_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "narrative_operation_mark_ck" CHECK ((("narrative_operation"."last_mark_canonical" IS NULL AND "narrative_operation"."last_mark_sha" IS NULL) OR ("narrative_operation"."last_mark_canonical" IS NOT NULL AND "narrative_operation"."last_mark_sha" IS NOT NULL AND (octet_length("narrative_operation"."last_mark_canonical") BETWEEN 1 AND 4096) AND ("narrative_operation"."last_mark_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "narrative_operation_result_ck" CHECK ((("narrative_operation"."result_canonical" IS NULL AND "narrative_operation"."result_sha" IS NULL) OR ("narrative_operation"."result_canonical" IS NOT NULL AND "narrative_operation"."result_sha" IS NOT NULL AND (octet_length("narrative_operation"."result_canonical") BETWEEN 1 AND 8192) AND ("narrative_operation"."result_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "narrative_operation_published_pair_ck" CHECK ((("narrative_operation"."published_scene_id" IS NULL AND "narrative_operation"."published_sequence" IS NULL) OR ("narrative_operation"."published_scene_id" IS NOT NULL AND "narrative_operation"."published_sequence" IS NOT NULL))),
	CONSTRAINT "narrative_operation_kind_base_ck" CHECK (("narrative_operation"."kind" = 'opening' AND "narrative_operation"."base_sequence" = 0 AND "narrative_operation"."base_scene_id" IS NULL AND "narrative_operation"."base_offer_id" IS NULL AND "narrative_operation"."selected_choice_id" IS NULL) OR ("narrative_operation"."kind" = 'decision' AND "narrative_operation"."campaign_id" IS NOT NULL AND "narrative_operation"."base_sequence" >= 1 AND "narrative_operation"."base_scene_id" IS NOT NULL AND "narrative_operation"."base_offer_id" IS NOT NULL AND "narrative_operation"."selected_choice_id" IS NOT NULL)),
	CONSTRAINT "narrative_operation_association_ck" CHECK (("narrative_operation"."campaign_id" IS NULL AND "narrative_operation"."capture_canonical" IS NULL AND "narrative_operation"."kind" = 'opening' AND "narrative_operation"."phase" IN ('opening-preparing', 'rejected')) OR ("narrative_operation"."campaign_id" IS NOT NULL AND "narrative_operation"."capture_canonical" IS NOT NULL AND "narrative_operation"."campaign_id" = "narrative_operation"."reserved_campaign_id" AND "narrative_operation"."phase" <> 'opening-preparing')),
	CONSTRAINT "narrative_operation_result_phase_ck" CHECK (("narrative_operation"."phase" IN ('opening-preparing', 'admitted', 'running') AND "narrative_operation"."result_canonical" IS NULL) OR ("narrative_operation"."phase" IN ('result-ready', 'published') AND "narrative_operation"."result_canonical" IS NOT NULL) OR ("narrative_operation"."phase" = 'rejected')),
	CONSTRAINT "narrative_operation_published_phase_ck" CHECK ((("narrative_operation"."published_scene_id" IS NOT NULL AND "narrative_operation"."phase" = 'published') OR ("narrative_operation"."published_scene_id" IS NULL AND NOT ("narrative_operation"."phase" = 'published')))),
	CONSTRAINT "narrative_operation_published_binding_ck" CHECK (("narrative_operation"."phase" <> 'published') OR ("narrative_operation"."published_sequence" IS NOT NULL AND "narrative_operation"."published_scene_id" IS NOT NULL AND "narrative_operation"."published_sequence" = "narrative_operation"."base_sequence" + 1 AND "narrative_operation"."published_scene_id" = "narrative_operation"."reserved_scene_id")),
	CONSTRAINT "narrative_operation_obstruction_ck" CHECK (("narrative_operation"."obstruction" IS NULL AND "narrative_operation"."reason" IS NULL AND "narrative_operation"."phase" <> 'rejected') OR ("narrative_operation"."obstruction" IS NOT NULL AND "narrative_operation"."phase" NOT IN ('published', 'rejected') AND "narrative_operation"."reason" IS NOT NULL AND (("narrative_operation"."obstruction" = 'held' AND "narrative_operation"."reason" IN ('authority-revoked', 'capacity', 'deadline', 'preparation-unavailable', 'execution-unavailable', 'publication-unavailable')) OR ("narrative_operation"."obstruction" = 'uncertain' AND "narrative_operation"."reason" IN ('effect-unsettled', 'custody-conflict', 'observation-unavailable')))) OR ("narrative_operation"."obstruction" IS NULL AND "narrative_operation"."phase" = 'rejected' AND "narrative_operation"."reason" IS NOT NULL AND "narrative_operation"."reason" IN ('invalid-result', 'unsupported-input', 'authority-denied', 'execution-rejected'))),
	CONSTRAINT "narrative_operation_obstruction_enum_ck" CHECK (("narrative_operation"."obstruction" IS NULL) OR ("narrative_operation"."obstruction" IN ('held', 'uncertain')))
);
--> statement-breakpoint
CREATE TABLE "narrative_scene" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"operation_id" uuid NOT NULL,
	"parent_scene_id" uuid,
	"post_view_canonical" text COLLATE "C" NOT NULL,
	"post_view_sha" text COLLATE "C" NOT NULL,
	"passage_canonical" text COLLATE "C" NOT NULL,
	"passage_sha" text COLLATE "C" NOT NULL,
	"adoption_canonical" text COLLATE "C" NOT NULL,
	"adoption_sha" text COLLATE "C" NOT NULL,
	"offer_id" uuid NOT NULL,
	"offer_canonical" text COLLATE "C" NOT NULL,
	"offer_sha" text COLLATE "C" NOT NULL,
	"title" text COLLATE "C" NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "narrative_scene_campaign_id_uq" UNIQUE("campaign_id","id"),
	CONSTRAINT "narrative_scene_campaign_sequence_uq" UNIQUE("campaign_id","sequence"),
	CONSTRAINT "narrative_scene_campaign_id_sequence_uq" UNIQUE("campaign_id","id","sequence"),
	CONSTRAINT "narrative_scene_operation_uq" UNIQUE("operation_id"),
	CONSTRAINT "narrative_scene_offer_uq" UNIQUE("offer_id"),
	CONSTRAINT "narrative_scene_uuid_ck" CHECK ((substr(("narrative_scene"."id")::text, 15, 1) = '4' AND substr(("narrative_scene"."id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_scene"."campaign_id")::text, 15, 1) = '4' AND substr(("narrative_scene"."campaign_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_scene"."operation_id")::text, 15, 1) = '4' AND substr(("narrative_scene"."operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("narrative_scene"."offer_id")::text, 15, 1) = '4' AND substr(("narrative_scene"."offer_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (("narrative_scene"."parent_scene_id" IS NULL) OR ("narrative_scene"."parent_scene_id" IS NOT NULL AND (substr(("narrative_scene"."parent_scene_id")::text, 15, 1) = '4' AND substr(("narrative_scene"."parent_scene_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))))),
	CONSTRAINT "narrative_scene_sequence_ck" CHECK (("narrative_scene"."sequence" BETWEEN 1 AND 2048)),
	CONSTRAINT "narrative_scene_parent_ck" CHECK (("narrative_scene"."sequence" = 1 AND "narrative_scene"."parent_scene_id" IS NULL) OR ("narrative_scene"."sequence" > 1 AND "narrative_scene"."parent_scene_id" IS NOT NULL)),
	CONSTRAINT "narrative_scene_title_ck" CHECK ((octet_length("narrative_scene"."title") BETWEEN 1 AND 200)),
	CONSTRAINT "narrative_scene_post_view_ck" CHECK ((octet_length("narrative_scene"."post_view_canonical") BETWEEN 1 AND 4096) AND ("narrative_scene"."post_view_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "narrative_scene_passage_ck" CHECK ((octet_length("narrative_scene"."passage_canonical") BETWEEN 1 AND 4096) AND ("narrative_scene"."passage_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "narrative_scene_adoption_ck" CHECK ((octet_length("narrative_scene"."adoption_canonical") BETWEEN 1 AND 4096) AND ("narrative_scene"."adoption_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "narrative_scene_offer_ck" CHECK ((octet_length("narrative_scene"."offer_canonical") BETWEEN 1 AND 65536) AND ("narrative_scene"."offer_sha" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
ALTER TABLE "narrative_campaign" ADD CONSTRAINT "narrative_campaign_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "narrative_campaign" ADD CONSTRAINT "narrative_campaign_opening_operation_fk" FOREIGN KEY ("owner_id","opening_operation_id") REFERENCES "public"."narrative_operation"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_campaign" ADD CONSTRAINT "narrative_campaign_active_operation_fk" FOREIGN KEY ("id","active_operation_id") REFERENCES "public"."narrative_operation"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_campaign" ADD CONSTRAINT "narrative_campaign_head_scene_fk" FOREIGN KEY ("id","head_scene_id","head_sequence") REFERENCES "public"."narrative_scene"("campaign_id","id","sequence") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_operation" ADD CONSTRAINT "narrative_operation_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "narrative_operation" ADD CONSTRAINT "narrative_operation_owner_campaign_fk" FOREIGN KEY ("owner_id","campaign_id") REFERENCES "public"."narrative_campaign"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_operation" ADD CONSTRAINT "narrative_operation_base_scene_fk" FOREIGN KEY ("campaign_id","base_scene_id","base_sequence") REFERENCES "public"."narrative_scene"("campaign_id","id","sequence") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_operation" ADD CONSTRAINT "narrative_operation_published_scene_fk" FOREIGN KEY ("campaign_id","published_scene_id","published_sequence") REFERENCES "public"."narrative_scene"("campaign_id","id","sequence") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_scene" ADD CONSTRAINT "narrative_scene_operation_fk" FOREIGN KEY ("campaign_id","operation_id") REFERENCES "public"."narrative_operation"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrative_scene" ADD CONSTRAINT "narrative_scene_parent_fk" FOREIGN KEY ("campaign_id","parent_scene_id") REFERENCES "public"."narrative_scene"("campaign_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "narrative_campaign_owner_created_idx" ON "narrative_campaign" USING btree ("owner_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "narrative_operation_opening_reserved_campaign_uq" ON "narrative_operation" USING btree ("reserved_campaign_id") WHERE "narrative_operation"."kind" = 'opening';--> statement-breakpoint
CREATE INDEX "narrative_operation_opening_collection_idx" ON "narrative_operation" USING btree ("owner_id","created_at" DESC NULLS LAST,"client_key" DESC NULLS LAST) WHERE "narrative_operation"."kind" = 'opening';