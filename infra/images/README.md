# Images

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Builds the immutable API, Web and Worker images for the release environment (`Dockerfile.api`, `Dockerfile.web`, `Dockerfile.worker`). The API image also holds the starter content (`content/starter`), the built-in Storytellers (`content/storyteller`) and the command that publishes them.

`pnpm images:publish <registry>` builds all three from the checked-out revision, pushes them as `<registry>/storyhand-<name>:<short revision>` and prints one line `<name> sha256:<digest>` for each. A build or push that fails prints `<name>: build failed` or `push failed` instead, and the command exits 1.

## Known gaps

- No job of CI builds an image. `distribution/` and `release/` are Kind-specific or unused and are retired by conformance ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
