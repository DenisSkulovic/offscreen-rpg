-- A text that stands on a text erased in the same transaction may be stored in another form (TV-85);
-- every other change of a stored text stays refused. No grant changes: the runtime role already updates
-- exactly the frame columns. PostgreSQL cannot tell whether the new frame gives the same words (a read
-- checks the digest), nor whether the new depth and chain bytes are true.
CREATE OR REPLACE FUNCTION "public"."stored_text_guard_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.erased_at IS NULL
		AND NEW.id = OLD.id
		AND NEW.scope_id = OLD.scope_id
		AND NEW.digest = OLD.digest
		AND NEW.byte_length = OLD.byte_length
		AND NEW.created_at = OLD.created_at THEN
		IF NEW.erased_at IS NOT NULL THEN
			IF NEW.payload IS NULL
				AND NEW.base_id IS NULL
				AND NEW.encoding = OLD.encoding
				AND NEW.depth = OLD.depth
				AND NEW.chain_bytes = OLD.chain_bytes THEN
				RETURN NEW;
			END IF;
		-- An erasure of this transaction marks its texts with now(), the start of the transaction, which
		-- also holds across savepoints. An erasure marked otherwise, or earlier, admits nothing here.
		ELSIF EXISTS (
				SELECT FROM "public"."stored_text"
				WHERE scope_id = OLD.scope_id AND id = OLD.base_id AND erased_at = now()
			)
			AND (NEW.base_id IS NULL OR (
				NEW.base_id <> OLD.id AND EXISTS (
					SELECT FROM "public"."stored_text"
					WHERE scope_id = OLD.scope_id AND id = NEW.base_id AND erased_at IS NULL
				)
			)) THEN
			RETURN NEW;
		END IF;
	END IF;
	RAISE EXCEPTION 'stored_text admits only the erasure of a text, and another form for one built on it';
END
$$;
