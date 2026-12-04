# MONO-D01-03 | Task queue

Base `6bd3621a11feb8653702ed95ec1c311c22f27ff7`; verify latest target. Proposed, selection none. Contract: [accepted target](../../../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md) · [review](../../../../../designs/open/monorepo-engineering/AB-REVIEW.md). See CHANGE for custody. Serial order below.

## T01 | Same-version catalog representation | PLANNER-READY (dependency-gated)
DEPTH=PATCH

Requires A1, planner refreshed exact manifest matrix and exclusive lock custody. May write `pnpm-workspace.yaml` and exactly the manifest paths/keys in SOURCE-MAP. Read workspace config, map and actual corresponding manifests. Insert native default `catalog:` with exactly listed values, change only dependencies/devDependencies matching exact listed pin to `catalog:`; peers, distinct Zod, workspace:* and ranges untouched. Preserve overrides, allowBuilds, patchedDependencies, .npmrc and Node/pnpm versions. No literal/version change. Source-only gate. Stop on changed manifest key/specifier; planner handles refreshed map, no incidental update.

## T02 | Lock equivalence and construction verification | PLANNER-READY (dependency-gated)
DEPTH=PATCH

Requires T01. Parent only writes `pnpm-lock.yaml`; run `pnpm install --lockfile-only --ignore-scripts` with pinned version, then compare against predecessor lock per PROOF. Run actual full `pnpm install --frozen-lockfile` only under later commission and existing approved install controls. No extra deps. Stop on any unexpected resolution/integrity/peer/snapshot or install-policy drift. Receipt normalized lock comparison, versions, exact install status. Separate actual prune proof owned by acceptance lead before join; no custom workaround. If failed retain branch diff for review, leave literal pins on integration target.
