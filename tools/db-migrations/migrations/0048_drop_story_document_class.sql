-- Drops the table of spoiler marks, rows included: the owner removed spoilers and approved it. Every API and
-- Worker process stops, or runs code without spoilers, before this: earlier code reads and writes the table.
-- The generator's CASCADE is left out, so that anything depending on the table refuses this.
DROP TABLE "story_document_class";
