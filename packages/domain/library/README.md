# @offscreen/library

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md), which also lists the [services](REQUIREMENTS.md#services) and [files](REQUIREMENTS.md#files).

Reading a Library as it stood at an edition. It has no table: the documents and editions belong to [Document Collections](../../platform/document-collections/README.md), and the caller gives every read its transaction and has already decided who may read.

The one public entry is `.`: `createLibraryServices`, whose `reading` is the service, with `allowRead` and `chooseVersion`.

## Build and test

```bash
pnpm test:unit --filter=@offscreen/library
```
