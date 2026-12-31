# Architecture of this product | which unit is which

**Owns:** which units speak the language of the product and which are generic. **Does not own:** the law that separates them ([architecture boundaries](../rules/architecture-boundaries.md#engineering-laws)), or the principles ([solution strategy](../../docs/architecture/solution-strategy.md#principles)).

## Product layer and generic units

- **Product layer:** `packages/domain/*`; the web packages `admin`, `library`, `stories`, `story-play` and `story-workbench`; `apps/*`; `tools/*`; the trees `docs/` and `.agents/`; and the units that build, deploy or run the application as a whole, which name its parts and describe each service in generic words: `infra/development`, `infra/environments`, `infra/images`, `infra/kubernetes` without its `platform/`, and `infra/verification`.
- **Generic, with no exception:** `packages/foundation/*`, `packages/ai/*`, `packages/commerce/*`, `packages/platform/*`; the web packages `http`, `design-system`, `document-viewer`, `authn` and `billing`; all other units under `infra/`; and any new unit not named above.
