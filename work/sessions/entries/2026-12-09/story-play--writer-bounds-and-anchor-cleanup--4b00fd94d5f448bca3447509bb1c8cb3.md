# Story Play | unused writer bounds retired, stale runbook anchor fixed

2026-12-09. Follows the [acceptance entry](story-play--requirements-acceptance--313c30452a7a4a83b55159e87dbae043.md). A compact direct Change commissioned by ChatGPT from the census in the generation-step evidence pass. Branch `change/story-play-cleanup-01-writer-bounds-anchors`, from main `d873ce268`.

- Removed `WRITER_POLICY.maxProfileBytes` and `maxDirectionBytes` (`writing/policy.ts`). A census refreshed on `d873ce268` found no consumer in packages, apps, tools or tests; only the declaration, the README gap and two historical session entries named them. The composition digest reads `WRITER_POLICY_VERSION` and `limits.maxSteps` only, so the version stays `1.0.0` and no enforced bound or persisted identity changes. The prompt bound stays Stories' 24,000 UTF-16 units.
- Removed the matching "Unused writer bounds" gap from the package README.
- Pointed the two links to the old `#local-story-play-scripted-or-live-transport` anchor (`docs/runbooks/development.md`, `infra/development/README.md`) at the current heading, `#local-story-play-live-and-scripted-together`.

Not changed: the generation-step mechanism and historical session entries. Next: independent built review, then a locked join if accepted.
