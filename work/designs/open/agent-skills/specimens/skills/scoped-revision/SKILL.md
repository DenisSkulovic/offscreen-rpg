---
name: scoped-revision
description: Prepare and apply a bounded revision to a synthetic draft when an explicitly admitted editing operation is available. Use for small requested document corrections.
allowed-tools: read_draft apply_revision
metadata:
  version: "1.0"
---

# Scoped revision

1. Read [the revision template](assets/revision-template.md).
2. Use `read_draft` if available to inspect the requested admitted draft.
3. Prepare the minimal correction and preserve unrelated text.
4. Use `apply_revision` only if the trusted environment admits the exact draft and operation. If not available, return the proposed revision without applying it.
5. Report the observed synthetic receipt and any rejected or unresolved change. Never publish or broaden scope.

The experimental allowed-tools metadata is descriptive for this application; it grants no access.
