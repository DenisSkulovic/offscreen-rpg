# TMP-01 | Source map

At inspected base:

| File / anchor | Blob / disposition |
| --- | --- |
| `packages/foundation/temporal-runtime/src/host.ts` `Host`, `openTemporalWorkerHost` | `958460fc574e92ac88091f2f44c26bcdf38b67dc` — retained during migration |
| `src/client.ts` `createClientConnection`, `namespaceRefusal` (same package) | `bc7a6a1497ec116759ab2886a73efeccd83e90a5` — unchanged |
| `src/index.ts` | `9653f190f3487f533f86606c300be8758f3369c9` — old exports unchanged |
| `package.json` exports/scripts | `96de578c7100a510764297617ee42a2af0404dc9` — only add `./worker` types/default |
| `tsconfig.json` / foundation config base | `7177e6eb86720ec5519f67261afd5f850dbb6b88` / `b74fa598fbf11c164c34316b36ccd877630cff0a` — strict NodeNext src to dist |
| `test/unit/client.test.mjs` harness | `45809cd4e1e20d9ca5a7004561aeafb184360fdd` — precedent for native factory substitution |
| `test/unit/host.test.mjs` | `c932a723e5bfe3505bc708d0d67bcbb825694c5a` — remains green, no edits |

Native `Worker.create`, `run`, `shutdown`, `getState`, `getStatus`, `NativeConnection.connect/close` are the actual SDK seam. Native source at v1.24.0 reviewed in dossier; no installed runtime here. `worker.ts` is new. API import stays client-only. Plain scope explicitly rejects plugins; Agents uses a different installed integration, not the SDK-tag sample. No plugin relaxation or TLS surface added here. The physical run must fulfill and state STOPPED before releasing native connection. A run or shutdown failure does not prove quiescence. Late create after abort requires run then native drain; no atomic cancellation claim. Existing Client borrower-settlement remains caller responsibility.
