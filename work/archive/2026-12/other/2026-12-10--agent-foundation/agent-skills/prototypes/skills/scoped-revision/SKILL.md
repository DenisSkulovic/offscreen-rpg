---
name: scoped-revision
description: Prepare and apply one bounded label correction to a synthetic record when an explicitly admitted editing operation is available. Use for small requested record revisions.
allowed-tools: read_editable_v1 replace_label_v1
metadata:
  version: '1.1'
---

# Scoped revision

1. Read [the revision template](assets/revision-template.md).
2. Use `read_editable_v1` if available to inspect the requested admitted record and current revision.
3. Prepare one minimal label correction; preserve all unrelated fields.
4. Use `replace_label_v1` only if the trusted environment admits the exact record, expected revision and operation. If unavailable, return the proposed correction without applying it.
5. Report the observed synthetic receipt and any rejected or unresolved change. Never publish or broaden scope.

The experimental allowed-tools metadata is descriptive for this application; it grants no access.
