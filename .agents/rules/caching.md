# Caching | when a read is cached, where, and how it stays right

**Owns:** when a cache is added or refused, the load it is judged by, its layer, key, lifetime, removal and behavior under failure, and the record every cache has. **Does not own:** which record is the truth ([data integrity](../../docs/system/data-integrity.md#invariants)), who may read ([identity and access](../../docs/system/identity-and-access.md)), the browser's data ([web data](web-data.md)), or how the caches and the Redis client are built ([`@offscreen/cache`](../../packages/foundation/cache/REQUIREMENTS.md)). The reasoning and the trade-offs are in the [knowledge page](../knowledge/caching-and-performance.md).

Every sentence is binding. **A cache is decided by who reads what, how often and all at once, never by how long one read takes on a quiet machine.** A read of 1 ms that every user repeats can exhaust the database; a read of 40 ms that happens twice a day needs nothing.

## The load a cache is judged by

Judge for a company, not for today's traffic. Until the owner sets other numbers, plan for **50,000 accounts, 5,000 people active at once, and a burst of ten times the usual rate on one thing**: a template that became popular, a public collection, a release, a restart of every process. This is an assumption to calculate with, not a claim of capacity.

Write the sum down:

1. **Reads per second** = active people × actions per second × reads per action. Count repeats inside one action: one Storyteller step may read the same document several times.
2. **Load on the source** = reads per second × what one read costs the database and the process: statements, connection time, CPU, bytes. This is what a timing is for.
3. **Hit rate** = 1 − (different keys read in one lifetime ÷ reads in that lifetime). Many people reading a few things gives nearly 100%; everyone reading their own thing once gives nearly 0%.
4. **Load that remains** = load × (1 − hit rate). From 95% to 90% is not 5% worse: the source gets twice the work.
5. **The burst:** how many readers miss together when the entry is absent, and what that does to the source.

An estimate is enough to choose a design. A measurement under load is needed to claim the result.

## The decision

Answer in this order and stop at the first answer that ends it.

1. **Is it a decision that must be true now?** Permission, session validity, money, allowance, a command's precondition, a lock: **never answered from a cache.** Another design makes these reads cheap.
2. **Can the read be made unnecessary or cheap?** Fix the query or the index, read it once per action instead of five times, or load a small fixed set when the process starts. Do that first; a cache would hide the fault.
3. **Do many reads want the same value before it changes?** If the hit rate from the sum is low, a cache only adds a step. Refuse it.
4. **Is the load, or the burst, a real share of what the source can carry, or is each load slow, paid or limited by someone else?** If yes, cache it. If no, write the sum down with the number at which the answer changes, and build nothing.
5. **How old may the answer be, and what removes it?** If nobody can say, it is not ready to be cached.

The unit that owns the data makes this decision. A consumer does not cache another unit's answer behind its back.

## Which kind of value it is

| Kind                              | Example                                                              | Default                                                               |
| --------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Shared by everyone, never changes | A revision of a built-in storyteller, a version of a public document | The best case: cache by its id                                        |
| Shared by everyone, changes       | Which revision is the newest, the public catalogue                   | Short lifetime, or read the pointer fresh and cache what it points to |
| Belongs to one story or team      | A passage's text                                                     | Only if the sum shows enough repeated reads; scope in the key         |
| Belongs to one person             | Someone's list of stories                                            | Usually refuse: few repeats, more risk                                |
| Decides something now             | Session, permission, allowance                                       | Never                                                                 |

**Prefer "pointer fresh, content cached".** Ask PostgreSQL what is current and whether this person may read it: a small, indexed read. Then take the large, unchanging content from the cache by its version id. Nothing goes stale, because a new version is a new key.

## Where it lives

Take the first layer that carries the load. A second layer needs its own reason.

| Layer                 | Take it when                                                                                                              | Its limit                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| One request or step   | The same value is read several times in one piece of work                                                                 | Gone with the work                                                                              |
| Memory of the process | A small set of hot values that never change, or may be old for the whole lifetime                                         | Each process loads its own copy, a restart empties it, and no other process can remove an entry |
| Redis                 | Too large for every process, or many processes would all load it after a restart, or one removal must reach every process | A network call; it may be slow, empty or gone                                                   |
| Browser, CDN          | The same bytes go to the same browser again, or public bytes go to everyone                                               | Private answers are never kept in a shared cache; what a browser holds cannot be called back    |

- **No Redis call inside a database transaction** ([commits](../../docs/system/data-integrity.md#invariants)). Read the pointer and the permission, end the transaction, then ask Redis. Memory may be read inside one.
- **Server caches are for servers.** No package under `packages/web/` and no browser code imports `@offscreen/cache`.

## How it is built

- **Cache-aside:** read the key; on a miss read the source and store the value with a lifetime. Nobody writes to the cache alone, and Redis never holds the only copy.
- **Permission first, on every read, from the source.** A hit grants nothing.
- **Key:** `<capability>:<entity>:v<shape>:<id>[:<variant>]`, for example `storyteller:revision:v1:3f2a…`. It names everything that changes the answer: owner or story, language, filters. A value shared by everyone says so in its record. No credential, email or free text in a key. A changed shape raises `v`, never a flush.
- **Every entry has a lifetime and a size limit.** The lifetime is the oldest answer the product accepts; for content that never changes it only bounds memory and forgotten copies. Vary it downwards at random by up to 10%, so entries stored together do not expire together.
- **A change commits first, then removes the key.** Remove, do not overwrite.
- **Assume a late reader stores the old value after the removal.** It read before the change and writes after it. Version ids in the key prevent this. Otherwise the lifetime must be short enough to live with it, or the value is not cached.
- **One load per key in a process:** callers that miss together wait for the same load, and a failed load is not kept. A lock across processes, or renewing before expiry, needs a sum that shows one load per process is still too much.
- **A value from Redis is checked with its schema.** One that does not fit is a miss.
- **"Not found" is not cached,** unless the sum shows repeated misses; then for seconds.
- **Personal content** goes to a cache only when erasure reaches it: PostgreSQL is asked first whether the content still exists, erasure removes the key, and the lifetime bounds what a failed removal leaves. It never goes to process memory without the first of these.
- **Redis commands stay bounded:** no `KEYS`, no reading of a whole growing collection. Any key may be gone at any time.
- **One client per process,** made by `@offscreen/cache`, created and closed by the host, passed in as a parameter, with its short deadline, bounded queue and reconnect delays.

## When the cache fails

- **An error or a timeout is a miss.** It is counted and logged without the key, and readiness does not change.
- **Say whether the source can carry the load with an empty cache.** If yes, nothing more is needed. If no, the system depends on the cache: the number of loads at once is limited and the rest are refused with "busy", and a load test with an empty cache proves it before release.
- **Every cache can be switched off** by configuration, without a release.

## What is recorded and proved

The requirement set of the owning unit states each cache: what it holds, its kind, layer, key, lifetime, size limit, what removes it, how old an answer can be, what happens without it, and the sum that justifies it. A refused cache is recorded only when it will be proposed again, with the number that would change the answer.

Tests prove: a hit after a load; a different owner, version or filter never hits; expiry; removal after a change; a late reader; an unreadable value and a failing Redis count as misses; permission is asked on a hit; callers that miss together load once.

Metrics, by the name of the cache and never by key: hits, misses, errors, load time, entries removed for space. **A cache whose hit rate stays far below its sum is removed or redesigned.**

## Worked examples

They show how to reason. None of them decides that a cache is built.

- **A built-in storyteller, used by most stories. Likely yes, in memory.** Every step reads its revision and its skills. 5,000 active people with a step every two minutes are about 40 steps a second; at three reads a step that is 120 reads a second, and 1,200 in a burst, for perhaps ten different revisions that never change. Hit rate: practically 100%. The set is small and holds nothing personal, so each process keeps it in memory, by revision id.
- **A document in a public collection that everyone opens. Likely yes, in Redis.** Readers are many, versions never change, and the text can be large. Whether the collection is still public and which edition is current is read fresh from PostgreSQL on every read, so withdrawing it works at once. Only the text comes from Redis, by its version.
- **The same document read four times in one Storyteller step. First keep it for the step.** That removes three of four reads without any shared cache. Then do the sum again.
- **The list of starter templates. No cache.** It is a small fixed set that comes with the release, so it is loaded at start.
- **Someone's list of stories. No.** One person reads it a few times between changes, so few reads hit, and a mistake in the key shows it to somebody else.
- **The session check. No.** It decides something now: a stale answer lets a signed-out person in. It is one indexed read. If its sum ever shows that PostgreSQL cannot carry it, that is a security design of its own, approved by the owner.
- **An account's remaining allowance. Never.** A stale number spends money that is not there.

## Sources

- [AWS Builders' Library: caching challenges and strategies](https://builder.aws.com/content/3K9TeXp6strMiJ4vhakpRD7BQWO/caching-challenges-and-strategies): when a cache is justified, one load at a time, tests without the cache.
- [AWS: caching best practices](https://aws.amazon.com/caching/best-practices/): is it safe, is it effective; a lifetime on every key; random variation.
- [Scaling Memcache at Facebook](https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf): remove instead of update, late writers, and one load at a time, which cut a peak of 17,000 database queries a second to 1,300.
- [Optimal probabilistic cache stampede prevention](https://www.vldb.org/pvldb/vol8/p886-vattani.pdf): renewing before expiry.
- [Google SRE: cascading failures](https://sre.google/sre-book/addressing-cascading-failures/) and [Marc Brooker: caches](https://brooker.co.za/blog/2021/08/27/caches.html): a cache that saves time against one the system cannot live without.
- [Microsoft: caching guidance](https://learn.microsoft.com/en-us/azure/architecture/best-practices/caching) and [cache-aside](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside): private and shared caches, and when not to cache.
- [Uber: an integrated cache](https://www.uber.com/blog/how-uber-serves-over-40-million-reads-per-second-using-an-integrated-cache/): late writers and comparing the cache with the source.
- [DoorDash's shared caching library, reported by InfoQ](https://www.infoq.com/news/2023/10/doordash-multilayered-cache/): one library, layers, a switch and metrics for each cache.
- [OWASP: multi-tenant security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html): the scope in the key, permission before the lookup.
- [Redis: client-side caching](https://redis.io/docs/latest/develop/reference/client-side-caching/) and [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html): copies in many processes, and private answers.
