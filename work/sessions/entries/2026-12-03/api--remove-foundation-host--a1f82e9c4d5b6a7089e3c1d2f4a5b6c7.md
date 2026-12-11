# API-02 | Retired experimental foundation host source removed

**Owner direction:** Remove the private synthetic API Foundation application under `apps/api/src/foundation/` and its dedicated tests; keep one conventional NestJS API at `src/main.ts`. Do not rehabilitate, preserve elsewhere, or replace the experiment. Git history is sufficient. Historical dev-environment registry, park/recovery, Helm fixtures and Kind loader paths for previously created api-foundation artifacts may remain for safe handling of legacy resources; activation remains refused.

**Agreed execution:** Delete foundation source and nine foundation test drivers; drop `api-foundation-build` / `api-foundation-runtime` Dockerfile stages; make `load-dev-slot-image.sh --api-foundation-artifact` refuse immediately; remove unused `@offscreen/storyteller-developer`, `@offscreen/temporal-runtime`, and `@offscreen/content-packages` from `@offscreen/api` when no surviving importer remains; document one application in the API README.

**Evidence:** API-02 commission on integration branch `main` at `00c56dcb200d71c41e2b51f0806bf27bfda799df`.

**Next:** API-03 and further API renewal work are explicitly out of scope for this episode.
