# @offscreen/library

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md), which also lists the [services](REQUIREMENTS.md#services) and [folders](REQUIREMENTS.md#folders).

Reading a Library as it stood at an edition, and checking and saving changes to it. It has no table: the documents and editions belong to [Document Collections](../../platform/document-collections/README.md), the caller gives every call its transaction, or the tools the means to open one, and has already decided who may read and change.

Three public entries:

- `.`: `createLibraryServices`, whose services are `reading` and `changes`.
- `./agent-tools`: `createLibraryTools`, the Storyteller's four tools. It is an entry of its own so that reading does not load [Agents](../../ai/agents/README.md).
- `./testing`: `MemoryLibraryReading`, the reads of an edition over documents a test names. Only test files import it.

## Build and test

```bash
pnpm test:unit --filter=@offscreen/library
```
