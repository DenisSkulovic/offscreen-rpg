# Temporal platform requirements

Component requirements of `infra/kubernetes/platform/temporal/`, ID prefix `TMP`. **Owns:** the in-cluster durable-execution server of the release definition. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); its databases and their role ([PostgreSQL platform](../postgres/REQUIREMENTS.md), PG-4, PG-5); compatibility of durable-execution changes ([durable execution](../../../../docs/system/compatibility-and-delivery.md#durable-execution)); the workflows and the client ([`@offscreen/temporal-payloads`](../../../../packages/foundation/temporal-payloads/README.md)). The source map is in the [README](README.md).

## Purpose

Run the Temporal server for the API and the Worker on any cluster, persisted in PostgreSQL. An environment that uses Temporal Cloud attaches it as an external service (KUB-4) and does not enable this unit.

## Required behavior

- **TMP-1** The upstream Temporal server chart at a pinned version runs the server, with history and visibility both persisted in PostgreSQL and no other store (no Cassandra, MySQL or Elasticsearch). (not built)
- **TMP-2** Apply creates and upgrades the Temporal schema before the server version that needs it rolls out; if the schema step fails, the server is not upgraded. (demonstration)
- **TMP-3** Every Temporal namespace the applications use is declared in values with its retention, which is short enough for the [bound for an erased story](../../../../docs/system/privacy-and-data-lifecycle.md#bounds), and apply creates it when it is absent. (not built)
- **TMP-4** The frontend accepts connections only from inside the cluster, and only from the API and the Worker. (not built)
- **TMP-5** Where values enable the web interface, it is reachable only inside the cluster. (not built)
- **TMP-6** The release's `helm test` reaches the frontend's health check. (not built)

## Invariants

- **TMP-7** The history shard count is set once per environment and never changes after the first install. (inspection)

## Not required

- Multi-cluster replication, archival or high availability of the server beyond its replica counts.
- Changing a namespace's retention by apply after it exists: that is an operator command.
