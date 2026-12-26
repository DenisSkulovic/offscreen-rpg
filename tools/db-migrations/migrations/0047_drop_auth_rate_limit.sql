-- AN-90: Better Auth no longer counts requests; the API limits them before they reach it (API-28). The
-- table held only counters of the current minute, so its rows go with it. Every API process stops before
-- this: code from before it counts each sign-in and sign-out here, and would fail them.
DROP TABLE "rate_limit";
