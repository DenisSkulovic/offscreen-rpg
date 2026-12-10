# Platform common

Shared pieces of the infrastructure toolkit's platform installers: the `release` profile and pins, the target guard and offline manifest rendering (`pnpm infra:render`).

## Requirements

### Purpose

Give every platform installer the same `release` profile, target verification and manifest rendering, and give operators an offline view of the manifests the installers apply.

### Required behavior

- **Rendering is offline and the same as install.** Rendering produces the manifests from the same chart and profile that installation uses, without contacting a cluster.
- **Manifest output contract.** YAML output is valid multi-document YAML with no heading or progress on stdout. Selected JSON output is one JSON array of the documents. An explicit compact `legacy` format stays available for existing callers. Output is produced by a real serializer: quoted strings stay strings, and multiline data and empty objects survive a round trip.
- **Commands are safe to explore** and machine output is stable, as the [operator control](../../../docs/system/observability-and-operability.md#operator-control) rule requires.
