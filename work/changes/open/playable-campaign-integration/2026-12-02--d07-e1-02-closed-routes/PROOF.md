# D07-E1-02 | assigned offline proof

All checks NOT RUN at planning. Root cwd, existing pinned dependencies, joined actual 01 and D04 codec/P01 prerequisites, explicit commission. No live resources, network, native, provider or app tests.

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
node --test packages/story-interface/dist/test/narrative-routes.test.js
pnpm repo:module-graph
```

Require all assigned commands PASS, exact three production/test paths and only one new export preserving 01/D04/legacy keys. Test actual compiled parser and builder independently against literal expectations.

| Case | Expected discriminator |
| --- | --- |
| Seven literal method/target pairs with canonical distinct IDs | Exact id, route parameters, method and caps for both parse and build; no caller-selected caps |
| History none, limit, before, limit&before; collection none, limit, complete cursor, limit&cursor | Literal query order, omitted fields absent, exact UTC colons, limits 1 and 50 and sequences 1 and 2048; exact roundtrip |
| Wrong methods (including POST/HEAD/OPTIONS), missing/wrong prefix, case changes, trailing/duplicate slash, encoded slash/id, fragment, whitespace/control/non-ASCII | Null, no recognized route |
| Uppercase UUID, non-v4/wrong variant, invalid/empty IDs; zero, sign, leading zero, 2049, huge sequence; limits 0/51/huge | Null; builder invalid typed values also null |
| Empty/extra query, unknown/duplicate/out-of-order keys, partial cursor, plus/percent-encoding, extra equals, query on nonpaged route | Null; no normalization |
| Malformed timestamp, non-UTC/offset, impossible date, non-millisecond timestamp, noncanonical cursor key | Null through actual D04 cursor parser |
| Over-256 raw target, valid prefix plus garbage; unsupported route id or invalid builder cursor/limit | Null without accepting truncated/alternate path |

Use D04 actual validators, not copies or mock success. No claims about raw HTTP/Next behavior, auth, command/receipt correlation, serialization or real domain authority. Those remain explicit successors and native M1 proof in group/canonical verification owner. Report inherited hard graph/build failure and stop affected join; no weakening graph or broad suite. Actual counts only.
