# Images

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Builds the immutable API and Web images for the release environment (`Dockerfile.api`, `Dockerfile.web`), prepares their production workspace closure and loads them onto the release cluster's nodes.

## Known gaps

- There is no Worker image (IMG-7), no bundle of its Workflows (IMG-11), no image with the makers' texts (IMG-12) and no publish command (IMG-9): the [release runbooks](../../docs/runbooks/README.md) build with `docker build` and load images onto Kind nodes. `distribution/` and `release/` are Kind-specific or unused and are retired by conformance ([INFRA-REQ-01](../../work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).
