# Object storage

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

What the S3 store that is attached to a released environment has to do. No store runs in the cluster, so this folder holds no values or release.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What an attached store guarantees |
| `tests/object-storage.test.ts` | What is not built yet: the check of a store at a provider |

For the local cluster the store runs beside it and is checked there: [`infra/kind/objects.sh`](../../../kind/README.md), whose [tests](../../../kind/tests/objects.integration.ts) prove these statements.

## Known gaps

- A store that an operator attaches at a provider has no check of its own (OS-6, OS-10).
