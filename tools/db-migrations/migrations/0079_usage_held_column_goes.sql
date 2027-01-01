-- Held money goes (USG-299): the release before names the column in no statement (USG-300). This
-- changes the catalog only, and rewrites no row. It locks usage_meter alone, so it waits for the
-- payments under way and cannot deadlock with one. The check of the settled amount stays.
ALTER TABLE "usage_meter" DROP COLUMN "held_microusd";