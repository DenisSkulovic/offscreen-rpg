# Domain reset | package architecture convention

**Owner direction:** Before removing the rejected domain implementations, establish a familiar internal structure for ordinary monorepo packages. Domain packages are not special mechanisms: they encapsulate a cohesive slice of functionality and data shapes, with a clear public boundary. The owner specifically asked for conventional locations for PostgreSQL tables, Zod schemas and Temporal workflows, and challenged the meaning of `contracts/` and the placement of business logic.

**Working design:** [Package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md). Feature-oriented modules with selective technical folders, curated exports, `schemas/`, `db/` with tables/queries, `workflows/` and `activities/` when needed, ordinary integration adapters and local tests. No compulsory folder checklist, generic layering or duplicate validation shapes. Keep existing shared migration history and transaction authority. Public import restrictions should be mechanically enforceable; folder aesthetics require human judgment.

**Evidence:** Remote main `cf66a82e3e42c13c3963d47e0c9aada585adfc3a` inspected for package structure, manifests, code-quality policy and database ownership; Node, Drizzle, Temporal and vertical-slice references reviewed. All three domain visions are published. No runtime tests, source changes or local checkout inspection. This is design capture, not policy promotion, construction or deletion authorization.

**Next:** Map the current domain packages and consumers to the agreed visions; settle exact removal, data/migration, technical supersession and in-flight work boundaries. Use the architecture convention when refining replacements; avoid a repository-wide folder reshuffle.
