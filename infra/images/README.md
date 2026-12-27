# Images

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Builds the immutable API and Web images for the release environment (`Dockerfile.api`, `Dockerfile.web`), prepares their production workspace closure and loads them onto the release cluster's nodes.

## Known gaps

- There is no Worker image with its Workflows (IMG-7), no image with the starter content and the built-in Storytellers (IMG-12) and no publish command (IMG-9): the [release runbooks](../../docs/runbooks/README.md) build with `docker build` and load images onto Kind nodes. `distribution/` and `release/` are Kind-specific or unused and are retired by conformance ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).
