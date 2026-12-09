# MONO-COV-01 | Independent built-result review

**Reviewer:** ChatGPT, 2026-12-09. **Candidate:** `ad6d0eb5869f6419307aa401152530347fe73f94` (parent `4af8e6438`); main inspected at `373a7b5cf`.

## Verdict: ACCEPT with closure conditions

- The executable diff implements the selected native-glob solution correctly.
- Requirements, completeness within scope, necessity and transition are satisfactory.
- Kept intact:
  - existing enforcement;
  - both suppression domains;
  - CI diagnostic independence of typed lint from the full build;
  - the dependency error-count safeguard.
- The `lint:typed` failure at `packages/domain/story-play/src/commands/launch.ts:24` is inherited. It does not block this Change, and Story Play source is not repaired here.

The candidate was unpublished, so acceptance binds to the supplied diff and candidate identity.

## Closure conditions and custodian evidence

1. **Reviewed delta.** The local commit `ad6d0eb58` matches the reviewed diff. It changes five files: the three executable files carry 14 changed lines, matching the reviewed diff, and the other two are the requirement page and the Change record. No other control file changed.
2. **New tools-workspace witness.** A disposable `tools/specimen-coverage` workspace was used, then removed. It had a minimal `package.json`, `src/permitted.ts` importing `node:path`, and `src/prohibited.ts` importing `@offscreen/does-not-exist`.
   - With the candidate roots, both modules are cruised: `permitted.ts` has no violation, and `prohibited.ts` breaks `no-unresolvable` at severity `error`. The JSON summary shows 1 error, and `err-long` exits 1.
   - With the old named roots, neither module is cruised.
   - No configuration names the workspace.
3. **Main refreshed.** Main moved to `747aa79c5` (STO-LIFE-01, ADM-REQ-01) after review; it was merged into the Change branch. Nothing changed between `4af8e6438` and that tip in the controls, configs, lockfile, suppression files, hooks, `scripts/` or the requirement page. The reviewed controls are unchanged by reconciliation.
4. **Publication.** Published with `CHECK_STRUCTURE_FLAGS="--allow-control-change ad6d0eb5869f6419307aa401152530347fe73f94"`; hooks not bypassed.
5. **Authorized target-copy gate.** Result recorded in the [Change](CHANGE.md) status with the landed SHA.

Preserved exclusions:

- no Knip policy change, D3 work, new rules, scripts or dependencies;
- no retired tooling restored;
- MONO joint qualification remains outstanding.
