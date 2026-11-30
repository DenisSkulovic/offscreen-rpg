# DER-E1-04 | source acceptance

```sh
bash -n infra/images/development/build.sh
bash -n infra/images/development/load-dev-slot-image.sh
node --test tools/dev-environments/test/dev-slot-startup.test.mjs
```

Fake Docker/Kind/loader commands only. Require complete suite passing or exact pre-existing failure adjudication with reproduced unchanged baseline and consequence; no blanket waiver. Existing tests `slot image script reports build, control-plane and worker failures` and `concurrent slot loads of one fingerprint build once` must pass with correct deterministic fake contract, or genuine failed implementation proof stops join. New tests: empty/unreadable inventory -> distinct behavior; existing wrong/missing label and short-tag collision refuses zero build/tag; appeared ref during build refuses; invalid digest; unchanged artifact hit zero builds, both node aliases verified zero loads; source drift after waiting/hit no publication; same fingerprint concurrent build once, foreign slot unaffected; agent stdout exact binding JSON and no alias; agent/ordinary timing labels hit/miss, lock wait, distribution and alias independently, no credentials. Actual layer cache hit remains unmeasured; never label artifact hit as layer hit. No release changes, no live build/import. Joint acceptance lead measures true unchanged warm activation only after owner permission and capacity check.

**H04 discriminator:** inject two distinct full 64-hex fingerprints with identical first 16 characters. Concurrent cooperating invocations (one hint, one no-hint) against one fake shared Docker inventory and actual flock must contend on the same union lock path, with a barrier holding first publisher inside its lock. Exactly one build/publication succeeds; the second observes existing exact tag/different full label and refuses with zero build/tag/distribution/alias/receipt. Assert one shared lock inode/path, full label retained, no overwrite, same-fingerprint concurrent case still builds once, different-prefix union/agent lock keys independent. Invalid hint rejected before lock path opening. Owner first native use requires old factory invocations settled; no global lock or release scope.
