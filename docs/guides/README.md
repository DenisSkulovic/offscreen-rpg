# Guides

A guide is a procedure a contributor carries out in their own checkout or workstation, on resources they own and can throw away: preparing a machine, running and testing the system locally, authoring content. It gives prerequisites, exact commands, the expected result and troubleshooting. It states no requirements, explains no design and records no history. What a guide must contain and how it is audited is the [operations documentation rule](../../.agents/rules/operations-documentation.md). Operating an environment that others rely on is a [runbook](../runbooks/README.md).

**Start here:** [fresh-clone bootstrap](fresh-clone-bootstrap.md).

| Guide | Task |
| --- | --- |
| [Fresh-clone bootstrap](fresh-clone-bootstrap.md) | Prepare a workstation and reach a running local system |
| [Local development](local-development.md) | Choose between source-only work and host development, and run the tests that need no infrastructure |
| [Development](development.md) | Set up, run and stop host development with a per-checkout PostgreSQL |
| [Development observability](development-observability.md) | Run the optional per-checkout Grafana stack |
| [Local integration tests](local-integration-tests.md) | Run database and identity checks on a disposable database |
| [Content package authoring](content-package-authoring.md) | Author, validate and pin a world, rule or start package |
