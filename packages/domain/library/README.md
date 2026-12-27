# @offscreen/library

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md), which also lists the [services](REQUIREMENTS.md#services) and [files](REQUIREMENTS.md#files).

Reading a Library as it stood at an edition. It has no table: the documents and editions belong to [Document Collections](../../platform/document-collections/README.md), and the caller gives every read its transaction, or its tools the means to open one, and has already decided who may read.

Two public entries:

- `.`: `createLibraryServices`, whose `reading` is the service.
- `./agent-tools`: `createLibraryTools`, the Storyteller's four tools. It is an entry of its own so that reading does not load [Agents](../../ai/agents/README.md).

## Build and test

```bash
pnpm test:unit --filter=@offscreen/library
```
