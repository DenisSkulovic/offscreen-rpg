# Caching and performance: a decision guide for faster, correct systems

**For:** performance architect, backend/React engineer, database specialist, caching designer, operational reviewer and test strategist. **Trigger:** slow or expensive path, new cache proposal, throughput/latency target, stale UI, read-model choice, Redis incident, request waterfall, memory or contention. Not a mandatory primer for routine code edits.

**Navigate:** [start with a budget](#1-define-performance-in-terms-of-workload-and-user-outcome) · [diagnose first](#2-identify-the-bottleneck-before-changing-the-architecture) · [cache options](#3-choose-a-cache-location-and-consistency-contract) · [invalidation](#4-freshness-invalidation-and-race-design) · [other optimizations](#5-performance-is-more-than-caching) · [evidence](#6-design-and-measurement-evidence).

## Engineering premise

This page explains; the [caching rule](../project/PROJECT.md#what-to-load) of the project decides. How to run the cache server is on the page of its stack, named there too.

Caching trades **memory, duplicated state, complexity and potential staleness** for fewer or faster computations and reads. Performance engineering optimizes _the path and workload that matters_, not a method because it sounds slow or a subsystem because it's currently fashionable.

A high cache hit ratio can hide a severe hot-key stampede. A 100-ms endpoint can be terrible if the UI issues twenty sequential requests. One missing SQL index can make a Redis deployment look attractive. The right optimization depends on bottleneck, consistency, concurrency, growth and operational tolerance.

## 1. Define performance in terms of workload and user outcome

| Dimension      | Questions to answer                                                           | Consequence                                           |
| -------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------- |
| Target outcome | Fast first answer? Timely action completion? Low provider spend?              | Different critical path and metrics                   |
| Workload       | Requests/sec, concurrent users, bytes, key distributions, reads/writes?       | Hot spots and cache working set differ                |
| Latency        | p50/p95/p99, client total, server processing, background delay?               | Averages hide rare but painful stalls                 |
| Capacity       | CPU, heap, DB pool, locks, queue, provider rate/concurrency?                  | Scale the constrained resource, not every service     |
| Data staleness | May a public read lag? What about a command?                                  | Some data can be cached; some must be revalidated     |
| Reliability    | What happens if cache/storage/proxy fails?                                    | Graceful slow fallback versus fail-closed behavior    |
| Cost           | Cache instances, network calls, bytes, extra queries, invalidation complexity | A faster read may cost more infrastructure/human work |
| Evolution      | Dataset size, cardinality, hot keys and version churn?                        | Prefetch/write-through can become wasteful            |

Set _representative scenarios_ before numeric targets. Judge capacity by the [design load](../project/PROJECT.md#places), not by a quiet local run. If the requirement is unspecified, measure first and propose a conditional budget.

**Useful distinction:** latency per request vs throughput vs saturation vs user-perceived response. A system can have low CPU and awful latency due to I/O, DB locks or downstream queueing. The bottleneck may move after the first optimization.

## 2. Identify the bottleneck before changing the architecture

Work backward from an actual slow end-to-end path:

1. Browser: long tasks, hydration, giant JS bundle, repeated renders, images, layout/reflow, client waterfalls.
2. HTTP/proxy: TLS/connect latency, caching misses, retry amplification, buffering and timeouts.
3. Node/API: event-loop blocking, serialization, synchronous CPU, too many concurrent promises, auth/session reads.
4. DB: query planning, missing/wrong indexes, N+1, lock waits, pool queueing, large sorts, replicas.
5. Cache: remote Redis network round trips, key distribution, miss storms, eviction or stale reads.
6. Worker/Temporal: accepted queue versus completion, activity concurrency, retry backlog.
7. External provider: rate/cost ceilings and uncertain results; not under ordinary SQL control.

**A new service does not eliminate its dependency's latency.** A cache doesn't fix expensive writes or business operations that must hit the authoritative DB. Increasing Node replicas can worsen DB pool contention. Faster SQL can shift the bottleneck to serialization or rendering.

### What evidence matters?

- Trace request ID through key stages; compare slow versus normal examples.
- For SQL, inspect the actual query plan, row counts, buffer reads, join and sort choices.
- For Node, measure event-loop delay/CPU/heap where the workload suggests blocking; don't diagnose from memory percentage alone.
- For frontend, use browser Performance/React profiling and network waterfall rather than random memoization.
- For queues, measure arrival/completion rates, oldest-item age and retry counts, not just length at one instant.
- If missing telemetry prevents attribution, a **small diagnostic instrumentation slice** may be worth more than optimization code.

**Prioritize** by observed contribution to user outcome, frequency, severity and change/operating cost. Optimize dominant terms on the actual critical path, not whichever component has a large file.

## 3. Choose a cache location and consistency contract

| Approach                                   | Fit                                                               | Trade-offs                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| No cache, indexed SQL/query improvement    | Small/medium data or correctness-sensitive reads                  | DB work stays visible; may already meet target                              |
| Per-process memory                         | Repeated local immutable/static values, a copy in each process    | Restart/scale-out incoherence, unbounded heap unless limited                |
| Redis shared cache-aside                   | Repeated expensive reads across instances, rebuildable values     | Extra service/network, invalidation, stampede, staleness, tenant-key safety |
| HTTP browser/proxy/CDN                     | Public or immutable representations, repeat consumers             | Cache keys, Vary, private data leaks, invalidation and client age           |
| Server-side Next fetch/request memoization | Repeated reads within rendering/request lifetime                  | Version/framework semantics, scope and authenticated cache safety           |
| Client query cache                         | Navigational server state with known identity and freshness       | Stale UI, cache key identity, invalidations, logout isolation               |
| Materialized DB/read projection            | Expensive joins, statistics or derived views, predictable refresh | Lag/rebuild, storage and write amplification                                |
| Precomputation/read-through                | Expensive stable computation often reused                         | Cold-start and wasted computation for unused keys                           |
| Write-through/write-behind                 | Specific consistency/performance patterns                         | Two-write failures, deferred durability and replay ordering                 |

There isn't one universal "cached layer" for all data. A published immutable product description may be cached by revision; a live stock level or usage quota needs authority checking at the owning operation. A derived order summary can have a short-lived cache but no separate right to change the order.

### Cache identity is part of security and correctness

A cache key is an equivalence claim: “these reads may return the same value.” Variables such as tenant/user, order, selected revision, locale, query filters and permission scope may distinguish otherwise identical-looking resources. Do not blindly concatenate user-controlled strings; use structured, bounded key construction.

**Not all caches need tenant IDs inside keys** if isolation is guaranteed by physical namespace/cache instance or authorization-aware upstream design. The key invariant is _no accidental cross-authority sharing_. On logout/switch-user, client-private caches require deliberate partition or eviction.

## 4. Freshness, invalidation and race design

### Cache-aside and the delayed reader

```text
T0 R starts reading old DB version 10.
T1 W commits version 11.
T2 W invalidates cached value.
T3 R finishes old read and stores version 10 after invalidation.
T4 New readers see v10 even though invalidation succeeded.
```

**"Invalidate on write" is necessary in many designs but not sufficient for arbitrary concurrent readers.** TTL bounds how long a stale value remains, not whether stale repopulation can happen. Correctness approaches differ:

- **Version-aware keys/read:** include immutable source version, or accept only a value matching current version.
- **Generation token / fenced cache publication:** reader caches only if no newer generation won.
- **Write-through ordered publication:** server controls sequence and source identity; complexity increases.
- **Short TTL or stale-while-revalidate:** acceptable only when staleness is an intentional user contract.
- **Bypass cache for authority:** often best for commands and eligibility checks.

The correct solution depends on whether version metadata is cheap/reliable, whether writes are rare, and how stale a read may be.

### Stampedes, penetration and avalanche

- **Stampede:** many readers miss same hot key simultaneously; single-flight, bounded distributed coordination, early refresh or serve-stale can help.
- **Avalanche:** many keys expire together; TTL jitter and staggered warming can smooth spikes.
- **Penetration:** clients repeatedly request nonexistent keys; negative caching can help but risks masking creation of a previously absent resource.
- **Hot-key concentration:** even a 99% overall hit rate may conceal one dominant origin bottleneck; measure by key family and traffic distribution.
- **Write/read race after invalidation:** old reader repopulates stale data; version/fencing design above.

Be explicit about **where singleflight applies**: in-process deduplication protects one Node instance, not every replica; distributed lock has expiry/fencing failure modes and may be more expensive than a carefully bounded origin fallback.

### Three freshness promises

1. **Immutable by identity:** hash/revision-based content can be cached long if identity truly changes when bytes change.
2. **Eventually fresh projection:** TTL/event invalidation with documented lag and refresh behavior.
3. **Current authoritative decision:** bypass or revalidate against the owner at commit time.

Don't conflate these. A stale search result may be acceptable; a stale financial balance authorizing a new spend usually is not.

**Failure policy:** if a shared cache disappears, can the application safely read SQL (slower), return a stale public value, or must it reject an operation that depends on a limit? Choice is an **availability-versus-correctness** decision, not a universal “fail open gracefully.”

## 5. Performance is more than caching

### Database

Prefer query/index analysis before read replicas, sharding or dedicated search. Relevant options: rewrite N+1/fan-out, pagination/keyset, projected columns, composite/partial indexes, materialized views, partitioning for real large workloads, connection pool management. Beware query plan variation with skewed parameters and stale statistics. Indexes improve reads but add write overhead and migration risk.

### Node and async execution

Node handles I/O concurrency well, but synchronous CPU, large JSON parsing/stringify, unbounded promise fan-out and regex backtracking can block the event loop. A worker thread or background job can isolate expensive CPU/long tasks; it brings serialization/worker lifecycle cost. Backpressure and concurrency limits often matter more than adding threads.

### Browser/React

Distinguish network waterfall, server-render delay, hydration, JS parse, layout and React render cost. Use profiling to find expensive components or broad invalidations; memoization and virtualization are conditional. Server/client component split changes bundle weight, security and data fetching. Image/font choices affect load, layout and readability. A visually attractive heavy screen can have poor interactive performance.

### Capacity and tail latency

Service rate, concurrent occupancy and queueing are different. If a request takes 30 seconds, even low arrival rates can saturate a small worker pool. As utilization nears effective capacity, p95/p99 can grow rapidly. Choose deadline-aware queueing, admission control, load shedding, bulkheads or capacity expansion by criticality and workload, not a fixed global timeout increase.

### Scaling out: units, shared parts and time

**Capacity of a system is per-unit capacity times running units, bounded by whatever they share.** A per-process limit (500 streams, 20 slots) is a sizing input, not a system capacity. Ask three things of every limit: what one unit carries, how many run, and how fast one is added.

- **Horizontal first.** Orchestrators scale stateless processes by count. Resizing a running unit exists ([in-place Pod resize](https://kubernetes.io/blog/2025/12/19/kubernetes-v1-35-in-place-pod-resize-ga/) is stable since Kubernetes 1.35), but it is used to right-size requests, not to follow load minute by minute; a Node.js process also does not use more cores because it was given them. Vertical growth is the route for what cannot be multiplied: the primary database, a single-writer lock.
- **Autoscaling reacts in minutes, not seconds.** The [Horizontal Pod Autoscaler](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) evaluates every 15 seconds, by default scales up without a stabilization window and limited to doubling (or four Pods) per period, and waits 300 seconds before scaling down. Add image pull, start and readiness. A spike shorter than that is served only by the replicas already running, so the floor, the headroom and admission control decide it, not the maximum.
- **Scale on the signal that saturates.** CPU fits CPU-bound request handling. I/O-bound work (a worker waiting for a model provider) fills its slots with low CPU: scale it on backlog or slot use, for Temporal with [KEDA's scaler](https://keda.sh/docs/latest/scalers/temporal/) or the Worker Controller. Long-lived connections scale on their count.
- **Shared parts turn scale-out into contention.** Each replica brings its own pool: replicas times pool size, plus overlap during a rollout, must stay below the database's connection limit, or a pooler stands between. The same holds for provider quotas, a global lock and pub/sub fan-out in which every replica hears every message.
- **Headroom is part of the design.** Size so that the peak, not the average, fits with one unit lost (N+1), typically below about 70% use. Decide the overload behavior before the cliff: bounded queues, per-tenant limits, refusal with a retry hint.
- **Scale-in is a failure mode of its own** for long-lived connections: every client of the removed replica reconnects at once unless reconnects are jittered or the server rotates connections during the drain ([Mercure on rolling updates](https://mercure.rocks/docs/hub/rolling-updates)), and the termination grace period must exceed the drain.
- **A capacity is a measured fact with a named, repeatable run.** Everything else is a setting or an estimate.

### Optimization economics

Performance gains have opportunity cost. A cache that saves 5 ms on occasional requests but requires hours maintaining invalidation and privacy guards is a bad trade. A 300-ms UI delay on every action could matter much more. Record **measured before/after**, operational costs, and whether you accidentally changed semantic behavior.

## 6. Design and measurement evidence

A cache or optimization proposal provides:

| Item                    | Expected evidence                                                            |
| ----------------------- | ---------------------------------------------------------------------------- |
| User-relevant symptom   | Which operation, scenario and percentile/size/throughput                     |
| Hypotheses              | 2–3 realistic bottlenecks and discriminating measurements                    |
| Candidate approaches    | No-new-cache optimization and at least one other credible choice             |
| Consistency / ownership | What data is authoritative, identity/version and acceptable staleness        |
| Concurrency / failure   | Stampede, stale reader, cross-tenant key and Redis outage policy if relevant |
| Resource costs          | Memory, network, DB work, operational complexity, billing                    |
| Verification            | Correctness under reorder/failure plus representative measured improvement   |
| Reversal condition      | Which benchmark or changed workload would make another approach win          |

**Three realistic exercises:**

- **Cache invalidation race:** reader started before writer and populates after invalidation; prove the selected strategy doesn't publish obsolete version if strong freshness is required.
- **Hot key at midnight:** 500 clients miss after simultaneous expiry; show actual origin load with and without singleflight/jitter.
- **High hit ratio, slow page:** Redis hit rate is 99%, but client has a waterfall of 20 requests and DB lock waits on one endpoint; identify why a cache-centric “fix” isn't the answer.

**Owners in the project:** the [requirements](../project/PROJECT.md#places) on data integrity and the unit that caches; [observability guide](observability-and-production-diagnostics.md).

Primary: [Redis cache-aside](https://redis.io/docs/latest/develop/use-cases/cache-aside/), [Redis eviction](https://redis.io/docs/latest/reference/eviction/).

**Scope:** professional knowledge for coding-agent design and review, not permission to introduce Redis, change memory settings, run load tests or deploy infrastructure.
