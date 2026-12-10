# @offscreen/text-versioning

Requirements: [CONTRACT.md](CONTRACT.md).

Storage-free codec for versioned UTF-8 text: full and delta encoding with zstd, chain policy
predicates, digest-verified decoding and a per-process admission limiter. The encoder's
compression parameters and their reasons are commented in [`src/index.ts`](src/index.ts).

```ts
import { digestOf, encodeFull, encodeDelta, decodeChain } from '@offscreen/text-versioning';

const root = await encodeFull(v1);
const delta = await encodeDelta(v2, v1);
const text = await decodeChain([root, delta], digestOf(v2));
```

Development: `pnpm exec turbo run test --filter=@offscreen/text-versioning` runs the unit tests
after the package build, including a CommonJS `require()` round trip.
