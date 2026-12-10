# Guides

How-to guides for contributors: setting up a workstation, developing and testing locally, and authoring content. Operating procedures for clusters and recovery are [runbooks](../runbooks/README.md). Required behavior is in [product](../product/README.md) and [system](../system/README.md) requirements, not here.

**Start with the smallest tier that answers your question.** Source-only work needs no cluster. Paid model calls, protected mutation and live proof need separate explicit authorization; no guide grants it.

| Guide | Question |
| --- | --- |
| [Fresh-clone bootstrap](fresh-clone-bootstrap.md) | Supported workstation preparation (host check, dependencies) and the route to development. |
| [Local development](local-development.md) | Which tests require zero infrastructure, and how do I distinguish source-only work, host development and release-lab procedures? |
| [Game Authority seam](local-development.md#game-authority-seam) | How does the optional private story process stay off the public API and off Compose? |
| [Development](development.md) | How do I set up, run and stop host development with a per-checkout PostgreSQL? |
| [Development observability](development-observability.md) | How do I run the optional per-checkout Grafana stack? |
| [Local integration tests](local-integration-tests.md) | How do I run provider-free database and identity checks on a disposable database? |
| [Content package authoring](content-package-authoring.md) | How do I author, validate and pin a world, rule or start package? |
