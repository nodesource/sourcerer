<!-- GENERATED FILE — do not edit directly. Edit troubleshooting.yaml and run `npm run build:troubleshooting`. -->

# Node.js Production Troubleshooting Guide

This is the companion to [CHECKLIST.md](./CHECKLIST.md), organized the other way around: instead of "here is a control, verify it," this starts from "here is a symptom, how do I know what's actually happening, and what do I do next." Every entry ends with the checklist items it's grounded in — the troubleshooting guidance here isn't independent advice, it's the same rubric read from the incident side instead of the audit side. If a symptom's guidance and the checklist item it cites ever disagree, the checklist item is the one to trust and this file has drifted.

## How to use this guide

1. Find the symptom that matches what you're actually observing (check the aliases too — production incidents rarely announce themselves in the same words twice).
2. Work through **How do I know if this is happening** first — these are cheap, fast checks meant to confirm or rule out the symptom before you commit to a theory, using the same MCP tools and diagnostic techniques cataloged in the checklist's [Appendix C](./CHECKLIST.md#-appendix-c-diagnostic-asset-capture--analysis-tooling).
3. **Likely causes** is ordered roughly from most to least common in the authors' experience, not alphabetically — start at the top, but rule out whichever cause is cheapest to check first.
4. **What to do next** separates the immediate mitigation (stop the bleeding) from the permanent fix (the checklist item that, if it had already been verified true, would have prevented this or caught it sooner).
5. **Checklist items this draws on** is the justification trail — every claim above should be traceable to one of these.

### Start from the exit code

When a process has died, its exit code narrows the search before anything else does:

| Exit code | Usually means | Start with |
|---|---|---|
| 1 | An uncaught exception or unhandled rejection — the stack should be in the logs | Sudden spike in 5xx errors or crash loop |
| 134 (SIGABRT) | A V8 fatal error, most often "JavaScript heap out of memory" | Process crashes with "JavaScript heap out of memory" |
| 137 (SIGKILL) | Killed from outside: an OOM kill (`OOMKilled` in the pod status) or the end of a shutdown grace period | Process OOM-killed unexpectedly, or errors on every deploy |
| 139 (SIGSEGV) | A segmentation fault in native code | Process crashes with no JavaScript stack trace |

This guide is not exhaustive, and it isn't a substitute for the checklist itself — it's an index into it, organized for the moment you're already mid-incident and don't want to scan the whole checklist to find the six items that matter right now.

## Symptoms Covered

1. [High or steadily climbing memory usage (RSS)](#high-or-steadily-climbing-memory-usage-rss)
2. [Process OOM-killed unexpectedly (bare SIGKILL, no graceful shutdown, no heap-pressure warning)](#process-oom-killed-unexpectedly-bare-sigkill-no-graceful-shutdown-no-heap-pressure-warning)
3. [High CPU usage or rising event-loop delay](#high-cpu-usage-or-rising-event-loop-delay)
4. [Slow response times or latency degradation specifically under real concurrent load](#slow-response-times-or-latency-degradation-specifically-under-real-concurrent-load)
5. [Sudden spike in 5xx errors, or a crash-restart loop right after a deploy](#sudden-spike-in-5xx-errors-or-a-crash-restart-loop-right-after-a-deploy)
6. [Requests hanging or timing out with no clear error](#requests-hanging-or-timing-out-with-no-clear-error)
7. [Intermittent connection resets (ECONNRESET) or socket errors, worse under load](#intermittent-connection-resets-econnreset-or-socket-errors-worse-under-load)
8. [Disk usage climbing, or writes start failing unpredictably ("disk full")](#disk-usage-climbing-or-writes-start-failing-unpredictably-disk-full)
9. [Health checks failing, or the service is stuck in a restart loop without a clear application error](#health-checks-failing-or-the-service-is-stuck-in-a-restart-loop-without-a-clear-application-error)
10. [Authentication or authorization suddenly failing for many users at once](#authentication-or-authorization-suddenly-failing-for-many-users-at-once)
11. [Suspected security incident or anomalous application behavior](#suspected-security-incident-or-anomalous-application-behavior)
12. [A dependency update introduced unexpected behavior after tests passed](#a-dependency-update-introduced-unexpected-behavior-after-tests-passed)
13. [A deploy caused errors that never appeared in staging](#a-deploy-caused-errors-that-never-appeared-in-staging)
14. [A spike of load hitting the backing store right after a deploy or at a predictable interval](#a-spike-of-load-hitting-the-backing-store-right-after-a-deploy-or-at-a-predictable-interval)
15. [Message queue backlog growing, or consumers falling behind](#message-queue-backlog-growing-or-consumers-falling-behind)
16. [Real-time (WebSocket) messages not reaching some connected clients after scaling to multiple instances](#real-time-websocket-messages-not-reaching-some-connected-clients-after-scaling-to-multiple-instances)
17. [Unexpected cloud infrastructure cost spike with no corresponding traffic increase](#unexpected-cloud-infrastructure-cost-spike-with-no-corresponding-traffic-increase)
18. [DNS resolution failing or misbehaving (internal or external)](#dns-resolution-failing-or-misbehaving-internal-or-external)
19. [TLS certificate or domain registration expired unexpectedly](#tls-certificate-or-domain-registration-expired-unexpectedly)
20. [`node --test` (or the process generally) hangs and never exits](#node--test-or-the-process-generally-hangs-and-never-exits)
21. [Process crashes with "JavaScript heap out of memory"](#process-crashes-with-javascript-heap-out-of-memory)
22. [Errors or dropped requests on every deploy, scale-in, or restart](#errors-or-dropped-requests-on-every-deploy-scale-in-or-restart)
23. [High p99 latency while average CPU looks low](#high-p99-latency-while-average-cpu-looks-low)
24. [Service fails to start after a Node.js or dependency upgrade](#service-fails-to-start-after-a-nodejs-or-dependency-upgrade)
25. [Process crashes with no JavaScript stack trace (segfault or abort)](#process-crashes-with-no-javascript-stack-trace-segfault-or-abort)
26. [A vulnerability in a shipped version is being actively exploited](#a-vulnerability-in-a-shipped-version-is-being-actively-exploited)

---

## High or steadily climbing memory usage (RSS)

*Also described as: possible memory leak, memory usage never goes down, RSS keeps growing, heap looks fine but RSS is high*

### How do I know if this is happening?

- Break `process.memoryUsage()` down before theorizing: `heapUsed` growing means a JavaScript-level leak; `heapTotal` far above `heapUsed` means V8 holding freed pages (the memory-reducer plateau below); `external`/`arrayBuffers` growing means retained Buffers; RSS far above `heapTotal` + `external` points at native memory (addons, allocator fragmentation).
- Capture two heap snapshots of the same process well apart in time and diff live object counts by constructor — confirms an actual leak in a specific type rather than inferring one from a trend line. A snapshot pauses the process and needs about twice the heap in free memory, so take it from an instance with headroom (or out of rotation), start with heap sampling if memory is tight, and treat the file as sensitive data.
- Check GC trace output (`--trace-gc`, `--trace-memory-reducer`) for a sustained "high allocation" memory-reducer state that never resolves to a completed reducing GC — this is a real, distinct failure mode from a leak.
- Check whether the growth correlates with request volume (leak per-request) or is flat regardless of traffic (a one-time startup cost, or a fixed-size cache that's simply large).

### What likely explains it (roughly ranked)

1. An object with an internal recurring timer (a cache's expiry sweep, a poller) created per-request instead of as a singleton, never explicitly closed — a common concrete leak shape, alongside unbounded in-process caches or Maps and listeners added per request (which usually trigger a `MaxListenersExceededWarning` first).
2. A delayed-but-reclaimable GC/memory-reducer scheduling issue rather than a real leak — heapUsed is flat, RSS is not.
3. Retained Buffers or native/addon memory outside the V8 heap — RSS and `external` climb while `heapUsed` stays flat.
4. Large long-lived cached strings paying V8's two-byte storage cost (a single non-ASCII character anywhere in the string), or an inline base64 sourcemap bloating a cached bundle.
5. A duplicated in-flight load with no single-flight guard producing multiple live copies of the same large resource under concurrent cache misses.

### What to do next

1. Immediate: if a specific instance is critically close to its memory limit, restart it to buy time — this does not fix anything, it only resets the clock.
2. Diagnose using the two-snapshot comparison and GC-trace techniques above before changing any code — confirm which of the likely causes actually applies here.
3. If it's a timer-rooted leak: find and fix the missing `.close()`/`.stop()` call at the source.
4. If it's a GC-scheduling plateau, not a leak: don't deploy periodic `global.gc()` as a workaround — that masks the symptom and adds pause overhead. Track it as a known, bounded plateau and size infrastructure limits around it instead.
5. Add or check the runtime metric that would have caught this automatically going forward (heap-used vs. RSS tracked as separate series, alerting on divergence).

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** Per-thread `used_heap_size`, `total_heap_size`, `external_memory`, and `malloced_memory` and process `rss`, kept as history and read with `query_metric`, give the four-way breakdown above without reproducing the problem, and `list_threads` shows a worker thread growing while the main thread looks fine. `take_heap_sampling` is the low-overhead first capture, and `heap_summary` shows the live bytes each function allocated, by package. `take_heap_snapshot` pauses the process, so take it from an instance with headroom (the Console redacts snapshot strings by default); two snapshots of one process some minutes apart go into `heap_diff`, which lists the classes that grew, and the `ns-advanced-memory-leak-hunter` skill runs that comparison on demand. Retained sizes and retainer paths still need the file downloaded, and allocator fragmentation shows in the metrics but isn't diagnosed. A metric rule can watch these shapes with fixed numbers (`used_heap_size` per `heap_size_limit` above 0.9, or `rss` up more than 200MiB over an hour while `used_heap_size` moved less than 20MiB, the off-heap growth signature), but it can't compare two metrics with each other directly.

### Checklist items this draws on

- 🟡 **A sustained RSS plateau above live heap size is diagnosed via GC tracing and heap-snapshot diffing before being treated as a leak.** — §6 Performance & Scalability (`performance-scalability.rss-plateau-diagnosed-before-treated-as-leak`)
- 🟡 **Objects that internally schedule a recurring timer are explicitly closed/stopped when discarded, not just dereferenced.** — §1 Architecture & Codebase (`architecture-codebase.objects-with-internal-timers-explicitly-closed-when-discarded`)
- 🟡 **Large, long-lived cached strings are checked for accidental two-byte storage cost, and production builds avoid inline sourcemaps.** — §6 Performance & Scalability (`performance-scalability.v8-one-byte-vs-two-byte-string-storage-cost-for-cached-strings`)
- 🟡 **Caching strategy for expensive operations.** — §6 Performance & Scalability (`performance-scalability.caching-strategy-for-expensive-operations`)
- 🟡 **Load and soak testing before launch.** — §6 Performance & Scalability (`performance-scalability.load-and-soak-testing-before-launch`)

---

## Process OOM-killed unexpectedly (bare SIGKILL, no graceful shutdown, no heap-pressure warning)

*Also described as: container restarted with no error log, OOMKilled in pod status, process just disappears, exit code 137, Killed, SIGKILL with no stack trace*

### How do I know if this is happening?

- Check the orchestrator's own termination reason (`kubectl describe pod` → `Last State: Terminated, Reason: OOMKilled`, or the equivalent) — a bare SIGKILL with no application-level crash log is the signature.
- Compare the configured `--max-old-space-size` (or its absence) against the container's actual memory limit — without it, Node sizes V8's heap at roughly half the memory it detects, and that default is per isolate (every cluster worker and worker thread gets its own), so several isolates in one container can together exceed the limit. `node -p "process.constrainedMemory()"` inside the container shows what Node actually detected (0 means none).
- Confirm which cgroup version the host uses and which libuv version the deployed Node release bundles — an older Node on a cgroup-v2-only host can silently fail to detect the container's real memory limit at all.
- Sample `v8.getHeapStatistics().heap_size_limit` live from the actual running instance — a flag specified correctly in the deployment manifest doesn't guarantee it reached every instance.

### What likely explains it (roughly ranked)

1. No explicit heap ceiling, with the default (roughly half the detected memory, per isolate) too generous for what actually runs in the container — several cluster workers or worker threads each sizing against the same limit, or a small container where V8's 256 MB minimum is already half the limit.
2. The heap-size flag is set in the manifest but isn't actually reaching this specific instance (a templating gap, a stale replica).
3. An old Node/libuv combination can't perceive the container's cgroup v2 memory limit at all, so it's sizing for the host's full memory regardless of what's configured.
4. Memory growing outside the V8 heap — retained Buffers, native addons, allocator fragmentation — which no heap flag bounds: RSS climbs while `heapUsed` stays well under its ceiling.
5. Genuine unbounded growth (see the memory-leak symptom above) that simply reached the ceiling before anyone noticed the trend.

### What to do next

1. Immediate: if this is affecting multiple instances, raise the container memory limit as a stopgap while investigating — don't leave it flapping.
2. Set `--max-old-space-size` explicitly with real headroom below the container limit, and pin `--max-semi-space-size` alongside it (explicit values don't depend on cgroup detection working, and pinning the semi-space avoids V8's low-memory nursery cliff), budgeting the ceiling across every isolate in the container.
3. Verify the flag is actually live on every instance via `v8.getHeapStatistics()`, not just present in the manifest.
4. If the ceiling is correctly configured and still being hit, treat it as the memory-leak symptom above, not a container-sizing problem.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** An OOM kill is a `SIGKILL`, so the process can't report its own death: it sends no `exit` event, and 15 minutes after it vanishes `list_ended_processes` lists it with `ending: "lost"` and its peaks over its life, which separates a hard kill from a JavaScript crash (an `exit` with its code, error, and stack). `query_metric` with the dead process's `agentIds` for `rss`, `used_heap_size`, `heap_size_limit`, `external_memory`, and `malloced_memory` in the window before the kill shows which kind of memory was climbing, and `heap_size_limit` confirms the heap flag actually reached each process. An event rule on `type == "lost"` alerts on the kill, 15 minutes after the process was last heard from. It can't see the cgroup limit (`total_mem` is the host's) or the kill reason, and a host loss or any other `SIGKILL` also ends as `lost` (under N|Solid 6.3.10 and earlier, so does a V8 heap-limit abort; an upcoming runtime release reports one as an `exit` with `exitSignal: "SIGABRT"`), so confirm against the orchestrator's `OOMKilled` reason.

### Checklist items this draws on

- 🟡 **Node's heap ceiling is explicitly set to fit within the container's actual memory limit.** — §12 Container & Cloud-Native Infrastructure Hardening (`container-cloud-native-infrastructure-hardening.node-heap-ceiling-fit-to-container-memory-limit`)
- 🟡 **Memory-limit configuration is verified live, per-instance, via runtime introspection — not assumed correct because it's specified in the deployment manifest.** — §12 Container & Cloud-Native Infrastructure Hardening (`container-cloud-native-infrastructure-hardening.memory-limit-config-verified-live-per-instance`)
- 🔴 **Resource requests and limits set on every container.** — §12 Container & Cloud-Native Infrastructure Hardening (`container-cloud-native-infrastructure-hardening.resource-requests-and-limits-set-on-every-container`)
- 🟡 **A sustained RSS plateau above live heap size is diagnosed via GC tracing and heap-snapshot diffing before being treated as a leak.** — §6 Performance & Scalability (`performance-scalability.rss-plateau-diagnosed-before-treated-as-leak`)

---

## High CPU usage or rising event-loop delay

*Also described as: app feels sluggish under load, everything is slow but nothing is erroring, event loop blocked*

### How do I know if this is happening?

- Check event-loop-utilization (ELU) and event-loop-delay as their own metrics, not just host CPU — a single core pegged at 100% while others idle is a different problem (missing clustering) than ELU itself being saturated.
- Take a CPU flamegraph during the high-CPU window and look for a single hot function dominating — a synchronous JSON parse/stringify on a large payload, a regex, or a tight synchronous loop are the usual suspects.
- Check whether the delay correlates with a specific route/payload shape (points at one handler) or is uniform across everything (points at a shared dependency or the GC itself).
- If a threadpool-bound operation (password hashing, compression, `dns.lookup`, some native addons) is involved, check its own latency separately from CPU/event-loop metrics — threadpool contention shows flat event-loop delay while the operation itself queues (process CPU may still rise, since hashing and compression run on threadpool threads).

### What likely explains it (roughly ranked)

1. A single request driving event-loop delay to seconds via catastrophic regex backtracking (ReDoS) against attacker- or user-influenced input.
2. Synchronous I/O or a large `JSON.parse`/`.stringify()` in the request path.
3. The libuv threadpool (default size 4) is the actual bottleneck, not the event loop itself.
4. Missing multi-core utilization — one core saturated while the process could otherwise spread load across a cluster.

### What to do next

1. Immediate: if one endpoint is clearly responsible, rate-limit or temporarily disable it while investigating.
2. Capture a CPU profile during the high-CPU window (see the checklist's Appendix C for the options) to identify the exact function, not just the route.
3. If it's a regex against untrusted input, fix or replace the pattern and add a length cap; if it's sync I/O, convert to the async equivalent.
4. If it's threadpool contention, size `UV_THREADPOOL_SIZE` deliberately or offload the work to a worker thread.
5. Confirm clustering/multi-core utilization is actually in effect if CPU is imbalanced across cores.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** A `loop_blocked` event records each stall past the agent's blocked-loop threshold (200 ms by default) with its stack, and `event_stacks` groups those stalls across the fleet by frame, most frequent first, which often names the blocking function before anyone profiles. An event rule such as `type == "loop_blocked" && blockedFor > 1s` alerts on each one, and a rule that asks for shorter stalls than agents report makes the Console lower their threshold to match. `query_metric` shows `loop_utilization`, `loop_estimated_lag`, and `cpu_percent` for the window; with continuous profiling on, `list_assets` already holds profiles from the slow window (read them with `profile_hotspots`), and otherwise `take_cpu_profile` captures one with no restart or `--inspect` port. Thresholds are fixed values you set, not learned from history, and threadpool queueing isn't measured directly.

### Checklist items this draws on

- 🔴 **Asynchronous exclusivity in the request path.** — §1 Architecture & Codebase (`architecture-codebase.asynchronous-exclusivity-in-the-request-path`)
- 🔴 **ReDoS / algorithmic-complexity protection.** — §4 Security Posture (`security-posture.redos-algorithmic-complexity-protection`)
- 🟡 **The libuv threadpool size is sized deliberately, not left at Node's default of 4.** — §6 Performance & Scalability (`performance-scalability.libuv-threadpool-sized-deliberately`)
- 🔴 **Every available CPU core serves traffic, not just one.** — §6 Performance & Scalability (`performance-scalability.multi-core-utilization`)

---

## Slow response times or latency degradation specifically under real concurrent load

*Also described as: fine in staging, slow in production, latency climbs with traffic, fine at low traffic, falls over at peak*

### How do I know if this is happening?

- Check whether latency scales with request volume linearly (points at a per-request resource constraint) or jumps at a specific threshold (points at a pool/limit being exhausted).
- Check active vs. idle database connections against the configured pool max — connections pinned at the ceiling predicts imminent exhaustion errors.
- Check per-request query count against response payload size — a count that scales with result-set size is the N+1 signature.
- Check the database's top queries by total time (`pg_stat_statements` on PostgreSQL, `performance_schema.events_statements_summary_by_digest` on MySQL) and run `EXPLAIN` on the slowest: a full scan of a large table is a missing index, and it gets worse as the table grows, not only as traffic does.
- Trace a slow request end-to-end and check whether a downstream timeout is shorter than the work still happening beneath it (abandoned-but-still-running downstream work consuming capacity nobody is waiting on).

### What likely explains it (roughly ranked)

1. N+1 query pattern: one query per item in a loop instead of a JOIN/batch load, invisible at low traffic and expensive at real data volume.
2. A query with no matching index, scanning a table that has grown since launch; each one holds a pooled connection for its full duration.
3. Connection pool exhaustion — too small a pool, or a long-held database transaction holding a connection across an external call.
4. No bulkhead isolation: a single slow downstream dependency exhausting a shared pool that unrelated request paths also depend on.
5. Missing or inconsistent timeout budgets across a multi-hop call chain, multiplying wasted work under retry.

### What to do next

1. Immediate: if one downstream dependency is clearly degraded, verify circuit-breaking/bulkhead isolation is actually containing it to just the affected feature.
2. Check query count per request against payload size to rule in/out N+1 first — it's the cheapest check and the most common cause.
3. Check the top queries' plans for a full scan of a large table; an index built without blocking writes (`CREATE INDEX CONCURRENTLY` on PostgreSQL) is often the whole fix.
4. Check transaction duration as its own metric — a long-held transaction during the incident window points directly at connection/lock contention.
5. If it's pool exhaustion with no single obvious cause, size the pool against measured peak concurrency and add the bulkhead isolation if it's missing.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `query_metric` for `http_server` (p99), `loop_utilization`, `gc_dur_us` (p99), and `http_client` (p99) over the slow window, per process or grouped by app, separates a saturated event loop from GC pressure from a slow downstream, and a CPU profile from that window (a continuous one in `list_assets`, or `take_cpu_profile`) names the hot functions. With tracing on, `span_histogram` with `rootOnly` shows requests, failures and p99 per minute, so when latency rose is one query; `search_spans` with `rootOnly` and `order: "slowest"` finds the slowest requests, and `get_trace` lists each one's calls with counts and times (with `attributes`, each span's attributes too, a database span's statement where its instrumentation records one), so one query per row shows as a call count that grows with the result set; database calls appear only if their instrumentation is registered via `nsolid.otel.registerInstrumentations()`. It doesn't see pool waits, transaction duration, or query plans.

### Checklist items this draws on

- 🟡 **N+1 query patterns are prevented via JOINs or batch loading, not one query issued per item in a loop.** — §6 Performance & Scalability (`performance-scalability.n-plus-one-query-patterns-prevented`)
- 🔴 **Connection pooling for all datastores.** — §6 Performance & Scalability (`performance-scalability.connection-pooling-for-all-datastores`)
- 🟡 **Database transactions are kept short and explicit, and never held open across an external call or long-running computation.** — §6 Performance & Scalability (`performance-scalability.database-transactions-kept-short-and-explicit`)
- 🟡 **Dependency isolation (bulkheads).** — §7 Reliability & Resilience Engineering (`reliability-resilience-engineering.dependency-isolation-bulkheads`)
- 🔴 **Timeout/deadline budgets propagate across a call chain, not reset independently at each hop.** — §6 Performance & Scalability (`performance-scalability.timeout-budget-propagation-across-call-chain`)
- 🟡 **Hot-path queries are index-backed, checked against real query plans.** — §6 Performance & Scalability (`performance-scalability.hot-path-queries-index-backed-and-plan-checked`)

---

## Sudden spike in 5xx errors, or a crash-restart loop right after a deploy

*Also described as: CrashLoopBackOff, errors started right after deploy, process keeps restarting*

### How do I know if this is happening?

- Check whether the spike started at the exact deploy timestamp — if yes, treat this as a deploy-caused regression first, not an organic traffic issue.
- Check crash-loop/restart rate specifically in the minutes immediately following the deploy — a spike right after rollout is the signature of bad config reaching production despite any startup validation.
- Check whether old-version instances (still draining during a rolling deploy) are the ones erroring, not the new version — points at a migration/schema compatibility break, not application code.
- Check the crash handler's own log output actually reached the aggregator — stdout writes are asynchronous over a pipe, and a log line written immediately before `process.exit()` can be lost.

### What likely explains it (roughly ranked)

1. A database migration that isn't backward-compatible with the previous app version still running mid-rollout.
2. A migration that built an index with a blocking statement, or waited for a lock behind a long-running transaction, stalling writes (and the connection pool) until it finished.
3. A required environment variable or config value missing/malformed in this environment specifically, and startup validation didn't catch it because it validated after some other module already read it directly.
4. A liveness probe checking a downstream dependency, restarting every instance simultaneously the moment that dependency blips.
5. An unhandled exception/rejection in a new code path with no process-level crash handler catching it cleanly.

### What to do next

1. Immediate: if it's clearly deploy-correlated, roll back — don't debug forward while the current version is still receiving production traffic. The exception is a deploy that already ran a contract-phase (destructive) migration: the previous version may fail against the new schema, so roll forward with a fix or restore instead.
2. Check whether the rollback plan for this specific service has ever actually been executed before, not just documented.
3. If it's a migration compatibility issue, confirm the migration was expand-contract and the previous app version can still run against the new schema.
4. If it's a liveness-probe restart storm, confirm liveness never checks a downstream dependency — only readiness should.
5. Add the missing crash handler / config validation / migration safeguard before the next deploy, not after the next incident.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** Each process's `exit` event records its exit code and, for an uncaught error, the error and stack, even when the last log line was lost to an unflushed pipe (a handler that exits deliberately needs to call `nsolid.saveFatalError(err)` first). `event_stacks` with `type: "exit"` groups exits by error stack, so a crash loop reads as one error with a count, and `find_agents` with `where: app == "checkout" && processStart > ago(15m)` lists the processes started since, each with its `appVersion`, which shows whether the new release or the draining old one is restarting. An event rule on `type == "exit" && exitCode != 0 && !(exitSignal in ["SIGTERM", "SIGINT"])` with `count: 3` and `withinMinutes: 10` alerts on a crash loop without firing on the stops of a rolling deploy; N|Solid 6.3.10 and earlier report a stop as exit code 15 or 2 with no signal, so add `&& !(exitCode in [2, 15])` for them. With tracing on, `span_histogram` with `where: type == "http_server" && attr["http.status_code"].startsWith("5")` counts the traced requests that answered 5xx per minute, on demand: nothing alerts on spans, and there's no 5xx metric. It can't detect a migration incompatibility.

### Checklist items this draws on

- 🔴 **Database migrations decoupled from app deploys.** — §13 Deployment & Release Engineering (`deployment-release-engineering.database-migrations-decoupled-from-app-deploys`)
- 🟡 **Configuration validated at startup, not on first use.** — §1 Architecture & Codebase (`architecture-codebase.configuration-validated-at-startup-not-on-first-use`)
- 🔴 **Health check endpoints.** — §10 Observability: Monitoring, Logging & Alerting (`observability-monitoring-logging-alerting.health-check-endpoints`)
- 🔴 **Centralized error handling.** — §1 Architecture & Codebase (`architecture-codebase.centralized-error-handling`)
- 🔴 **Documented, tested rollback.** — §13 Deployment & Release Engineering (`deployment-release-engineering.documented-tested-rollback`)
- 🟡 **Index builds in migrations don't block writes.** — §13 Deployment & Release Engineering (`deployment-release-engineering.index-builds-in-migrations-dont-block-writes`)

---

## Requests hanging or timing out with no clear error

*Also described as: request never returns, client times out but server shows nothing wrong, stuck connections, ETIMEDOUT, UND_ERR_HEADERS_TIMEOUT, 504 Gateway Timeout*

### How do I know if this is happening?

- Check whether the hang is on the client side, at a load balancer/proxy, or genuinely inside the application — trace the request across each hop.
- Check whether a downstream call in the handler has an explicit timeout at all — a call with none can hang indefinitely if the dependency itself never responds and never errors (Node's `http.request` has no default timeout, and `fetch`'s default header and body timeouts are 300 seconds each).
- Check `server.keepAliveTimeout` against the upstream load balancer's own idle timeout — it needs to be longer, or Node closes a connection out from under the proxy mid-reuse.
- Check whether a deadline is actually propagated across a multi-hop call chain, or whether each hop is running its own independent timeout regardless of whether the original caller is still waiting.

### What likely explains it (roughly ranked)

1. A downstream call with no timeout configured at all.
2. Node's `keepAliveTimeout` shorter than the load balancer's own upstream keep-alive, causing connections to be dropped mid-reuse under sustained traffic.
3. A deadline that doesn't propagate — an outer timeout expired and returned an error to the client, but the abandoned downstream work is still running and holding a connection/thread.
4. A TCP-level dead peer never detected because Node doesn't enable OS-level keep-alive by default on long-lived connections.

### What to do next

1. Immediate: stop the bleeding without a code change where you can — a feature-flag kill switch or circuit breaker on the hanging dependency, or shedding load. Then add an explicit timeout to any outbound call missing one as a normal, reviewed change: a guessed timeout combined with client retries can turn a slow dependency into a retry storm.
2. Set `keepAliveTimeout` longer than the load balancer's idle timeout (Node's only enforced ordering between these settings is `headersTimeout` ≤ `requestTimeout`).
3. For a multi-hop path, confirm a timeout at the outermost caller actually cancels in-flight downstream work rather than each hop running to its own independent timeout.
4. For a long-lived connection (WebSocket, persistent DB/broker connection), confirm TCP keep-alive is explicitly enabled.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** A rising `http_server_abort_count` rate (`query_metric` reads counters as per-second rates) means clients or the load balancer are giving up on this service; `http_client_abort_count` counts outbound requests that were aborted or timed out, and staying flat while `http_client` p99 climbs suggests calls with no timeout at all. A metric rule with `agg: "rate"` can alert on either. `search_spans` with `order: "slowest"` and `where: kind == "client"` lists the slowest outbound spans with their attributes, the URL included. Load-balancer settings are invisible to it, and database calls only appear if their instrumentation is registered via `nsolid.otel.registerInstrumentations()`.

### Checklist items this draws on

- 🔴 **Backpressure & timeout budgets.** — §6 Performance & Scalability (`performance-scalability.backpressure-timeout-budgets`)
- 🟡 **Node’s HTTP server keep-alive and headers timeout are tuned correctly relative to the upstream load balancer.** — §6 Performance & Scalability (`performance-scalability.keepalive-headers-timeout-tuned-to-load-balancer`)
- 🔴 **Timeout/deadline budgets propagate across a call chain, not reset independently at each hop.** — §6 Performance & Scalability (`performance-scalability.timeout-budget-propagation-across-call-chain`)
- 🟡 **Long-lived connections detect a silently dead peer, through TCP keep-alive (which Node doesn't turn on by default) or a protocol heartbeat.** — §6 Performance & Scalability (`performance-scalability.tcp-keepalive-for-long-lived-connections`)

---

## Intermittent connection resets (ECONNRESET) or socket errors, worse under load

*Also described as: works fine normally, breaks under traffic spikes, random ECONNRESET, flaky client errors, socket hang up, ECONNRESET, fetch failed, UND_ERR_SOCKET, EMFILE: too many open files*

### How do I know if this is happening?

- Check whether resets cluster around sustained keep-alive traffic specifically, versus being spread evenly — points at Node's `keepAliveTimeout` being shorter than the load balancer's idle timeout.
- Check open file descriptor count against the configured ulimit at the moment of the resets — exhaustion causes exactly this symptom (can't accept/open new connections).
- Check whether a hostname involved is expected to support failover/load distribution across multiple IPs — the OS resolver often returns multiple records in a fixed order, and a long-lived keep-alive connection keeps using the address it was opened to.

### What likely explains it (roughly ranked)

1. File descriptor exhaustion under real concurrency, especially with a low hard limit (Node raises its own soft limit to the hard limit at startup, so the hard limit is what counts).
2. The keep-alive timeout mismatch between Node and the upstream load balancer described in the timeout/hanging symptom above.
3. A DNS-based failover that updated records but a long-lived process with an open keep-alive connection never re-resolved.

### What to do next

1. Immediate: check current file descriptor usage against the limit — if it's at or near the ceiling, that's the answer.
2. If it's FD exhaustion, size the limit deliberately for measured peak concurrency and verify the value the running process actually got (`/proc/<pid>/limits`) — the limit comes from the container runtime or host, not the image.
3. If it correlates with a recent DNS/failover change, confirm the resolution and connection-reuse behavior end-to-end rather than assuming DNS propagation alone fixed it.

### Checklist items this draws on

- 🟡 **The file descriptor limit (ulimit) is sized for actual peak concurrency, not left at the OS/container default.** — §6 Performance & Scalability (`performance-scalability.file-descriptor-ulimit-sized-for-concurrency`)
- 🟡 **Node’s HTTP server keep-alive and headers timeout are tuned correctly relative to the upstream load balancer.** — §6 Performance & Scalability (`performance-scalability.keepalive-headers-timeout-tuned-to-load-balancer`)
- 🟡 **Node's DNS resolution behavior is understood and accounted for when a hostname is expected to support failover or load distribution.** — §6 Performance & Scalability (`performance-scalability.dns-resolution-behavior-understood-for-failover`)

---

## Disk usage climbing, or writes start failing unpredictably ("disk full")

*Also described as: no space left on device, writes failing in unrelated places, crash handler itself fails to write*

### How do I know if this is happening?

- Check disk usage percentage per volume as its own metric — this should already be monitored, not discovered from application symptoms.
- Identify what's actually consuming the space: unrotated local log files, an unbounded temp-file directory, an upload staging area, or a dependency's own file-based logging independent of the main stdout pipeline.
- Check whether the failure is spreading unpredictably across unrelated code paths — that's the specific signature of a full disk, distinct from a clean out-of-memory failure.

### What likely explains it (roughly ranked)

1. A dependency's own file-based logging that bypasses the application's stdout-based logging pipeline entirely.
2. An unbounded temp-file or upload-staging directory with no cleanup policy.
3. Local log rotation genuinely absent, for a service that (unlike the recommended default) still writes logs to a local file.

### What to do next

1. Immediate: free space manually to restore service (delete old temp files, rotate/truncate the offending log), understanding this doesn't fix the root cause.
2. Identify and bound every source of local disk writage found during triage, not just the one that filled the disk this time.
3. Add disk usage as its own monitored metric with alerting well before capacity, if it wasn't already in place.

### Checklist items this draws on

- 🟡 **Disk space consumption — logs, temp files, uploaded/staged content — is bounded and actively monitored, not assumed unlimited.** — §10 Observability: Monitoring, Logging & Alerting (`observability-monitoring-logging-alerting.disk-space-and-log-rotation-managed`)

---

## Health checks failing, or the service is stuck in a restart loop without a clear application error

*Also described as: readiness flapping, liveness probe failing, orchestrator keeps killing healthy-looking pods*

### How do I know if this is happening?

- Check whether liveness specifically (not readiness) is failing — if liveness checks a downstream dependency, a brief blip there restarts every instance simultaneously, which is almost never the intended behavior.
- Check the health check's own response time — a health check doing slow, expensive work can become the bottleneck it's meant to detect.
- Check whether readiness is correctly failing (safely routing traffic away) versus liveness incorrectly failing (killing the process) for the same underlying dependency issue.

### What likely explains it (roughly ranked)

1. Liveness incorrectly checks a downstream dependency instead of only checking that the process itself is alive and responsive.
2. The health check itself has no timeout and is blocking on a slow dependency call.
3. Configuration validated at startup didn't catch a bad value because some other module read it first, causing an immediate crash-loop that looks like a health-check failure from the orchestrator's point of view.

### What to do next

1. Immediate: if liveness is checking a downstream dependency, that's almost certainly the fix — decouple it so only readiness reflects dependency health.
2. Add a short, independent timeout to both health endpoints if missing.
3. If it traces back to a bad config value, confirm startup validation runs before any other module's top-level code reads the same value directly.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `list_ended_processes` for the app shows a run of short-lived processes, each with how long it lived, how it ended, and its longest blocked loop, which confirms a restart loop, and `event_histogram` for the app's `exit`, `lost` and `connect` events per minute shows when it began and how fast it cycles; `loop_estimated_lag` history and `loop_blocked` events (grouped by stack in `event_stacks`) show whether the event loop stalled long enough to miss a liveness probe, the difference between a probe that's too strict and a process that's genuinely stuck. A process the orchestrator stopped shows as an `exit` (with code 15, and from an upcoming runtime release `exitSignal: "SIGTERM"`, when nothing handled `SIGTERM`) or, if its grace period ran out, as `lost` 15 minutes later. It doesn't see the probe configuration or the ingress.

### Checklist items this draws on

- 🔴 **Health check endpoints.** — §10 Observability: Monitoring, Logging & Alerting (`observability-monitoring-logging-alerting.health-check-endpoints`)
- 🟡 **Configuration validated at startup, not on first use.** — §1 Architecture & Codebase (`architecture-codebase.configuration-validated-at-startup-not-on-first-use`)

---

## Authentication or authorization suddenly failing for many users at once

*Also described as: everyone logged out at once, mass 401s/403s, auth started failing after a deploy or config change*

### How do I know if this is happening?

- Check whether a security-critical flag (an auth-enablement flag, a feature toggle) changed value or went unset — these should fail closed, so first confirm whether this is actually the flag failing open in the wrong direction, or failing closed and blocking everyone.
- Check whether a certificate or credential (a signing key, a database credential the auth path depends on) rotated recently — an application that caches a credential indefinitely breaks the instant it rotates.
- Check whether this correlates with a deploy that touched the RBAC matrix, session handling, or the auth-coverage audit's allowlist.
- Check whether the rejections are expiry or not-yet-valid (`exp`/`nbf`) failures. If so, compare the clock offset on the token issuer and on the servers rejecting (`chronyc tracking`, or the hosts' offset metric): an issuer whose clock is wrong makes every server reject its new tokens, while a single skewed server rejects only the requests it handles.

### What likely explains it (roughly ranked)

1. A credential-rotation event (a managed secret's scheduled rotation) that the application doesn't re-fetch, cached indefinitely from process startup.
2. A security-critical flag left unset or misconfigured after a deploy, and the fallback branch is more permissive or more restrictive than intended depending on which direction it failed.
3. A clock/certificate-expiry issue affecting token validation across the fleet simultaneously.

### What to do next

1. Immediate: if it's fleet-wide and sudden, check the most recent deploy and the most recent scheduled credential rotation first — in that order, since both are time-correlated and easy to check quickly.
2. If it's a caching issue, confirm the secret-fetch path has a bounded TTL and a retry-on-auth-failure fallback so a rotation doesn't need a full restart to recover from.
3. If it's a flag, confirm the fallback branch is the restrictive one, not the permissive one, and that comparison uses strict equality.

### Checklist items this draws on

- 🔴 **Security- and capacity-critical feature flags fail closed, not open.** — §4 Security Posture (`security-posture.security-critical-flags-fail-closed`)
- 🔴 **Application-side secret caching has a bounded TTL and a retry-on-auth-failure fallback, so an automatic credential rotation doesn’t cause an outage.** — §3 Secrets Management (`secrets-management.secret-cache-ttl-and-rotation-retry`)
- 🔴 **Authorization-relevant account state is re-checked from the source of truth on every request, not just at login.** — §2 Authentication & Authorization (`authentication-authorization.non-revocable-session-account-status-recheck`)
- 🔴 **Authorization is enforced against an explicit, documented role/resource access matrix, centrally — not re-implemented ad hoc per route.** — §2 Authentication & Authorization (`authentication-authorization.documented-rbac-access-matrix`)
- 🔴 **JWT claims (`iss`, `aud`, `exp`) are validated on every request, not just the signature.** — §2 Authentication & Authorization (`authentication-authorization.jwt-claims-validated-not-just-signature`)
- 🟡 **System clocks are synchronized (NTP) across every system whose logs might need correlating during an investigation.** — §14 Incident Response & Disaster Recovery (`incident-response-disaster-recovery.synchronized-clocks-for-forensic-timeline-reconstruction`)

---

## Suspected security incident or anomalous application behavior

*Also described as: unexplained outbound connection, unusual process behavior, possible compromise*

### How do I know if this is happening?

- Check for any recently-disclosed vulnerability in a dependency actually deployed with the running process (not just declared in a manifest) — a stronger signal than a static CVE list, though still not proof the vulnerable code path is reachable (see `dependency-supply-chain-security.vulnerability-triage-by-reachability`).
- Enumerate active handles/connections and confirm each traces back to a known, expected owner — an unexplained lingering socket is exactly the shape of both a resource leak and a covert channel.
- Check audit logs for the specific privileged action or time window in question — confirm the audit pipeline itself is actually ingesting data, not just that the expected entry is absent.

### What likely explains it (roughly ranked)

1. A dependency version bump that introduced a genuinely new capability (new network destination, new filesystem access) relative to its previous version — the "rug-pull" pattern.
2. A vulnerable code path that is actually reachable in this application, which a static dependency scan couldn't rank as urgent because it can't tell whether the vulnerable function is ever called.
3. A missing or broken audit-logging pipeline making it impossible to reconstruct what actually happened.

### What to do next

1. Immediate: isolate the affected instance if compromise is plausible, preserving state for investigation rather than immediately restarting it.
2. Check live vulnerability data and any recent dependency updates against their previous version's behavioral baseline.
3. Confirm the audit-logging pipeline was actually live during the window in question before concluding "nothing happened" from its absence.
4. Escalate per the incident-response runbook for this failure class, and follow the vendor-escalation matrix if a specific vendor component is implicated.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `list_vulnerabilities` ranks each app's findings by runtime evidence (installed, loaded by a process, or running: seen in a CPU profile in the last 30 days), which narrows reachability without proving it, and marks those whose CVE CISA lists as exploited in the wild (`knownExploited`), and `get_vulnerability` gives the dependency chain to each copy. `list_behaviors` shows npm packages that newly run programs, compile code with `node:vm`, use the network, start threads, or touch the file system compared with the app's earlier CPU profiles (weighted up when the change arrived with a new package version), and `compare_release_calls` lists those new calls by release; with tracing on, `search_spans` (`where: kind == "client"`) shows where outbound calls went. With the admin-tier Source code permission, the Console reads the code a process actually runs for comparison with the deployed artifact, and audits every read; `list_audit_events` (admin API tokens only) shows who captured, downloaded or changed what through N|Solid during the incident window. The watch only sees code that ran while a profile was taken, and never `eval` or `new Function`; it isn't an endpoint-detection or network monitor. NodeSource's Enterprise support is available 24x7 during an incident.

### Checklist items this draws on

- 🔴 **Automated vulnerability scanning in CI.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.automated-vulnerability-scanning-in-ci`)
- 🟡 **Dependency version updates are reviewed for newly-introduced capabilities relative to the previous version, not accepted just because tests pass.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.dependency-update-capability-diff-reviewed`)
- 🟡 **Open network, file, and timer handles with no traceable application-level owner are periodically audited.** — §4 Security Posture (`security-posture.orphaned-handles-audited-for-unexplained-resources`)
- 🟡 **Audit logging for privileged actions.** — §16 Compliance & Governance (`compliance-governance.audit-logging-for-privileged-actions`)
- 🟡 **Incident response runbook exists per common failure mode.** — §14 Incident Response & Disaster Recovery (`incident-response-disaster-recovery.incident-response-runbook-exists-per-common-failure-mode`)

---

## A dependency update introduced unexpected behavior after tests passed

*Also described as: worked before the last dependency bump, no code change, only a package update, behaves differently after npm update*

### How do I know if this is happening?

- Diff the updated package's behavior against its previous version — new outbound network destinations, new filesystem paths touched, new child-process spawning — not just its changelog.
- Check whether the update's install step ran any lifecycle scripts (preinstall/postinstall), and whether that's expected for this specific package.
- Check whether the update is reachable/exploitable in this application's specific call graph if a vulnerability was also disclosed around the same time.

### What likely explains it (roughly ranked)

1. A legitimate but behaviorally-different new version (the "rug-pull" pattern) that a passing test suite didn't catch because tests weren't written to notice a new capability being exercised.
2. A lifecycle script that ran code during install that wasn't expected or reviewed.
3. An actual supply-chain compromise of the package itself, distinct from an ordinary bug in a new release.

### What to do next

1. Immediate: pin back to the previous known-good version while investigating. If an actual compromise is plausible — an unexpected install script ran, or new network destinations appear — pinning back doesn't undo it: treat it as the suspected-security-incident symptom, rotate every credential that was present where the install ran (CI tokens, npm tokens, cloud credentials), and preserve the affected runner for investigation.
2. Confirm whether lifecycle scripts are disabled by default for installs and whether this package was an explicit, reviewed allowlist exception.
3. Review the capability diff between versions before deciding whether to re-adopt the update, a different version, or an alternative package entirely.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** N|Solid's behavioral watch does part of the capability diff at run time: `list_behaviors` flags an npm package that newly runs programs, compiles code with `node:vm`, uses the network, starts threads, or uses the file system compared with the app's earlier CPU profiles, weighted up when the change arrived with a new version of the package, and `compare_release_calls` lists new calls into those built-ins plus the packages added, removed, and upgraded between two releases. A behavior rule alerts on new ones. It reads CPU profile samples, so it needs a profile history (about 20 profiles per app; continuous profiling makes that likely), misses code that didn't run while profiled as well as `eval` and `new Function`, and doesn't name destinations or paths. NCM covers what happens before the process starts: scoring both versions shows whether the update newly added install scripts (rated critical risk), `eval` use, or unsafe regexes.

### Checklist items this draws on

- 🟡 **Dependency version updates are reviewed for newly-introduced capabilities relative to the previous version, not accepted just because tests pass.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.dependency-update-capability-diff-reviewed`)
- 🔴 **Package manager install-time lifecycle scripts (preinstall/postinstall) are disabled by default or explicitly allowlisted.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.install-time-lifecycle-scripts-disabled-or-allowlisted`)
- 🟡 **Vulnerability findings are triaged by reachability — whether the vulnerable code path is actually invoked by this application — not just presence in the dependency tree.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.vulnerability-triage-by-reachability`)

---

## A deploy caused errors that never appeared in staging

*Also described as: works in staging, breaks in production, passed CI, failed in prod, environment-specific bug*

### How do I know if this is happening?

- Check for a topology difference between staging and production — a different datastore engine/version, a different scale of concurrent traffic, or a config value that differs between environments beyond what's intentional.
- Check whether the failure is concentrated on old-version instances still draining mid-rollout, versus the new version specifically.
- Check whether this is a scale-dependent bug (N+1, connection pool sizing, a race condition) that simply never manifested at staging's traffic volume.

### What likely explains it (roughly ranked)

1. Local/staging environment doesn't match production's actual datastore engine or version, and a query/type-coercion behaves differently between them.
2. A migration or contract change that's incompatible with the previous app version still running during a rolling deploy.
3. A concurrency-dependent bug that only manifests at production's real traffic volume.

### What to do next

1. Immediate: roll back if the impact is significant, then reproduce in an environment that actually matches production's topology.
2. Close the staging/production parity gap that let this through, whatever it turns out to be.
3. If it's scale-dependent, add a load test that actually exercises production-shaped concurrency before the next release with a similar risk profile.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** Each process reports its `appVersion`, Node.js version, and installed packages. `event_stacks` with `type: "exit"` and `list_ended_processes` show which processes are failing, and `find_agents` with `where: appVersion == "1.4.2"` shows which release each runs, which separates the new release from the draining old one; `compare_release_calls` lists the packages added, removed, and upgraded between the two releases. With staging and production as separate tenants, `list_apps` and `get_sbom` in each show the Node.js and dependency versions that differ between them. It doesn't see datastore engines or versions, configuration values, or traffic shape.

### Checklist items this draws on

- 🟡 **Local development environment matches production topology for the datastore, not a lighter substitute.** — §1 Architecture & Codebase (`architecture-codebase.local-dev-matches-production-datastore-topology`)
- 🔴 **Database migrations decoupled from app deploys.** — §13 Deployment & Release Engineering (`deployment-release-engineering.database-migrations-decoupled-from-app-deploys`)
- 🟡 **Load and soak testing before launch.** — §6 Performance & Scalability (`performance-scalability.load-and-soak-testing-before-launch`)
- 🟡 **Progressive delivery.** — §13 Deployment & Release Engineering (`deployment-release-engineering.progressive-delivery`)

---

## A spike of load hitting the backing store right after a deploy or at a predictable interval

*Also described as: thundering herd, database spike every hour on the hour, cold cache after deploy overwhelms the DB*

### How do I know if this is happening?

- Check whether the spike timing lines up with a batch of cache keys sharing an identical TTL, or with every instance restarting cold at the same moment (a deploy).
- Check whether concurrent requests for the same not-yet-cached key each independently trigger their own load, rather than sharing one in-flight load.

### What likely explains it (roughly ranked)

1. A batch of cache entries with identical, non-jittered TTLs all expiring at the same instant.
2. No single-flight/request-coalescing guard, so N concurrent misses for the same key produce N redundant loads.
3. Every instance starting with a cold cache simultaneously after a deploy, with no warm-up strategy.

### What to do next

1. Immediate: if the backing store is currently overwhelmed, add temporary rate limiting or a circuit breaker in front of it while the cache recovers.
2. Add jitter to batch-populated cache TTLs so they don't all expire at the same instant.
3. Add a single-flight guard around the load path for any cache key that can receive concurrent misses.

### Checklist items this draws on

- 🟡 **Caching strategy for expensive operations.** — §6 Performance & Scalability (`performance-scalability.caching-strategy-for-expensive-operations`)

---

## Message queue backlog growing, or consumers falling behind

*Also described as: DLQ depth climbing, consumer lag increasing, queue depth alarm*

### How do I know if this is happening?

- Check dead-letter-queue depth and growth rate specifically, not just overall queue depth — sustained DLQ growth means something is failing repeatedly with nobody looking at it.
- Check whether a single poison message is blocking the whole queue rather than being isolated after its retry limit.
- Check whether a scheduled/cron-triggered producer is overlapping runs across replicas without distributed locking, effectively duplicating load into the queue.

### What likely explains it (roughly ranked)

1. A poison message with no per-message failure isolation blocking consumption of everything behind it.
2. A downstream dependency the consumer calls is degraded, and there's no circuit breaker/bulkhead protecting the consumer from piling up in step with it.
3. A cron/scheduled producer running duplicated across replicas with no distributed lock, doubling or tripling the real production rate.

### What to do next

1. Immediate: if a poison message is identified, manually route it to the DLQ to unblock the queue while root-causing it.
2. Confirm dead-letter handling and retry-limit behavior are actually configured, not just assumed.
3. Confirm the producer's scheduling has distributed locking if it runs across multiple replicas.

### Checklist items this draws on

- 🔴 **Message queue reliability.** — §7 Reliability & Resilience Engineering (`reliability-resilience-engineering.message-queue-reliability`)
- 🟡 **Scheduled job / cron reliability.** — §7 Reliability & Resilience Engineering (`reliability-resilience-engineering.scheduled-job-cron-reliability`)
- 🟡 **Dependency isolation (bulkheads).** — §7 Reliability & Resilience Engineering (`reliability-resilience-engineering.dependency-isolation-bulkheads`)

---

## Real-time (WebSocket) messages not reaching some connected clients after scaling to multiple instances

*Also described as: broadcast only reaches some users, worked with one instance, broke after scaling out, real-time feature intermittently silent*

### How do I know if this is happening?

- Confirm whether the deployment is running more than one instance — this class of bug is invisible in a single-instance staging environment by construction.
- Test the specific failure shape directly: connect a client to one instance, trigger the corresponding event via a different instance, and check delivery.
- Check whether events are routed through a shared pub/sub layer that reaches every instance — session affinity at the load balancer alone can't deliver an event raised on another instance.

### What likely explains it (roughly ranked)

1. No shared pub/sub backplane (sticky routing alone doesn't count) — an event triggered on one instance has no way to reach a client connected to a different instance.
2. A previously-working single-instance deployment recently scaled out without addressing this.

### What to do next

1. Immediate: if urgent, scale back to a single instance as a stopgap (accepting the capacity/availability tradeoff) while implementing a real fix.
2. Add a shared pub/sub layer (Redis pub/sub, a message broker) that every instance subscribes to; add load-balancer session affinity as well if any transport spans multiple HTTP requests (a long-polling fallback).
3. Add the cross-instance delivery test to a regular check so this doesn't silently regress again.

### Checklist items this draws on

- 🟡 **WebSocket and other persistent-connection features route cross-instance events through a shared backplane, with sticky routing added where the transport needs it.** — §6 Performance & Scalability (`performance-scalability.websocket-horizontal-scaling-requires-shared-backplane`)
- 🟡 **Long-lived connections detect a silently dead peer, through TCP keep-alive (which Node doesn't turn on by default) or a protocol heartbeat.** — §6 Performance & Scalability (`performance-scalability.tcp-keepalive-for-long-lived-connections`)

---

## Unexpected cloud infrastructure cost spike with no corresponding traffic increase

*Also described as: bill is way higher than usual, cost alert fired, spend doesn't match traffic*

### How do I know if this is happening?

- Check whether cost is attributable per-service (tagged/labeled) — if not, this diagnosis has to start there before anything else is possible.
- Check for a retry loop or a runaway process hammering a paid third-party API far more than normal traffic would explain.
- Check for a leaked connection pool or an unbounded resource (see the memory/CPU symptoms above) driving up compute costs without a matching traffic increase.

### What likely explains it (roughly ranked)

1. A bug causing an application-level cost driver (third-party API calls billed per-request) to run away, independent of infrastructure spend.
2. A resource leak (connections, memory, CPU) forcing over-provisioning or triggering autoscaling that wouldn't otherwise be needed.
3. A genuinely legitimate traffic or usage increase that simply wasn't attributed/expected — rule this out explicitly before assuming a bug.

### What to do next

1. Immediate: identify the specific service/resource driving the spike via per-service cost attribution before making any change.
2. If it's a runaway retry loop against a paid API, fix the retry logic and add jittered backoff if it's missing.
3. Add or fix per-service cost attribution and a budget-threshold alert if this wasn't caught earlier because neither existed.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `query_metric` on `http_client_count` (read as a per-second rate) grouped by app shows outbound call volume that rose without a matching rise in `http_server_count`, the shape of a retry loop against a paid API, and with tracing on, `search_spans` (`where: kind == "client"`) names the host being called. CPU and memory history covers the resource-leak case. It doesn't attribute cost or see infrastructure spend.

### Checklist items this draws on

- 🟢 **Cost observability.** — §10 Observability: Monitoring, Logging & Alerting (`observability-monitoring-logging-alerting.cost-observability`)
- 🟡 **Automatic retries and reconnection logic use jittered backoff, not fixed-interval or synchronized exponential backoff.** — §7 Reliability & Resilience Engineering (`reliability-resilience-engineering.retries-use-jittered-backoff`)

---

## DNS resolution failing or misbehaving (internal or external)

*Also described as: can't resolve our own domain, NXDOMAIN or SERVFAIL errors, DNS lookup failing to a dependency, internal service discovery broken, getaddrinfo ENOTFOUND, getaddrinfo EAI_AGAIN*

### How do I know if this is happening?

- Distinguish external (the public-facing domain won’t resolve for outside clients) from internal (service-to-service or cluster DNS, e.g. Kubernetes CoreDNS, failing while the public domain resolves fine) — different blast radius and a different owner to escalate to.
- Distinguish total resolution failure (NXDOMAIN/SERVFAIL — nothing resolves) from partial/stale resolution (resolves, but to an old or wrong address, and connections work intermittently) — the latter is often the already-covered pattern of a long-lived connection pinned to a stale IP after a DNS-based failover, not a DNS outage itself.
- Query the authoritative nameservers directly for the record in question, bypassing any local/recursive resolver cache, to see what’s actually published right now rather than what a cached resolver last saw.
- Check the domain’s registration status and expiry directly with the registrar — a lapsed domain can present as total DNS resolution failure that looks identical to a DNS provider outage at first glance.

### What likely explains it (roughly ranked)

1. Domain registration lapsed (auto-renew assumed enabled but wasn’t, or a stale payment method on file) — total failure, and usually the least expected cause since it isn’t a "DNS problem" or an application bug at all.
2. A DNS provider/nameserver outage, or a recent record change that was simply wrong (deleted, mistyped, pointed at the wrong target).
3. A recent, correct DNS change that hasn’t propagated yet, or a resolver serving a cached answer until its TTL expires.
4. Internal service-discovery DNS (cluster/CoreDNS) degraded specifically — only service-to-service calls fail while the public-facing domain resolves normally.

### What to do next

1. Immediate: check the domain's registration status and expiry with the registrar directly — fastest to rule in or out, and the most common entirely self-inflicted cause.
2. Query the authoritative nameservers directly for the affected record(s), bypassing local/recursive caching, to confirm what’s actually published right now.
3. If the published records are correct but resolution is inconsistent across clients, treat it as propagation/TTL lag, not an outage — wait it out, and consider a shorter TTL going forward for anything expected to change on short notice.
4. If only internal service-to-service DNS is affected, escalate to whoever owns cluster/internal DNS, not the external domain registrar — confirm which one first so the escalation goes to the right place immediately.
5. If the actual complaint is "requests intermittently reach the wrong/old backend" rather than resolution failing outright, treat this as the DNS-failover/keep-alive-pinning symptom instead — the fix is different (re-resolve behavior in the client), not a DNS-side problem at all.

### Checklist items this draws on

- 🟡 **Node's DNS resolution behavior is understood and accounted for when a hostname is expected to support failover or load distribution.** — §6 Performance & Scalability (`performance-scalability.dns-resolution-behavior-understood-for-failover`)
- 🟡 **DNS registrar and TLS certificate authority support/escalation documented.** — §15 Vendor Support & Escalation Matrix (`vendor-support-escalation-matrix.dns-registrar-and-certificate-authority-escalation`)
- 🟡 **A single consolidated vendor contact sheet exists and is kept current.** — §15 Vendor Support & Escalation Matrix (`vendor-support-escalation-matrix.consolidated-vendor-contact-sheet-kept-current`)

---

## TLS certificate or domain registration expired unexpectedly

*Also described as: certificate expired warning, SSL error in browser, site suddenly untrusted or unreachable, TLS handshake failure, domain expired, CERT_HAS_EXPIRED, unable to verify the first certificate, UNABLE_TO_VERIFY_LEAF_SIGNATURE*

### How do I know if this is happening?

- Confirm which of three distinct things actually happened first — a public-facing TLS certificate expired (a browser cert-invalid warning), an internal/service-mesh certificate expired (service-to-service TLS or mTLS handshake failures, no browser involved), or the domain registration itself lapsed (the domain doesn’t resolve, or shows a registrar parking page) — each has a different fix and a different owner.
- For a certificate, check the actual expiry date on the live certificate currently being served (e.g. via `openssl s_client`, not what a config file or dashboard claims) — a renewal that updated some instances but not others behind a load balancer produces a patchier failure than every instance failing uniformly.
- For a domain, check registration and expiry status directly with the registrar, and confirm whether auto-renew was actually enabled and current — not assumed enabled because it was configured once.

### What likely explains it (roughly ranked)

1. Automated certificate renewal (ACME/Let’s Encrypt or equivalent) silently stopped working — a changed DNS validation record, an expired renewal credential, a rate limit — and nobody was alerted, since the alerting that should have caught it days earlier depends on the same monitoring pipeline.
2. Domain auto-renew was never actually confirmed enabled, or the payment method on file with the registrar lapsed.
3. A certificate was renewed but not rolled out to every instance behind a load balancer — some instances still serve the old, now-expired one.
4. An internal-only certificate (service mesh or internal CA) expired, distinct from the public-facing certificate — breaks service-to-service calls, not external users, so it often first surfaces as the "authentication suddenly failing" or an internal 5xx symptom rather than looking like a certificate problem at all.

### What to do next

1. Immediate: identify which of the three (public cert, internal cert, or domain registration) is actually affected by checking the live certificate’s real expiry and the registrar’s domain-status page directly — don’t guess from a dashboard or from what "should" be configured.
2. If a renewal automation failed, fix it and trigger a renewal manually right now, then separately find out why the alert that should have fired days before expiry never did — both need fixing, not just the immediate outage.
3. If domain auto-renew lapsed, renew immediately with the registrar and confirm auto-renew and a current, valid payment method afterward — don’t just re-enable it and assume it will hold next cycle.
4. If some instances still serve the old certificate, confirm the new one actually rolled out fleet-wide — checking one instance and calling it fixed is exactly how this recurs partially a second time.
5. Once resolved, verify (or add) the certificate-expiry and domain-expiry monitoring items elsewhere in this checklist actually have live, alerting coverage — this failure mode is specifically supposed to be caught with lead time, not discovered via a user-facing browser warning.

### Checklist items this draws on

- 🟡 **TLS everywhere internally, not just at the edge.** — §4 Security Posture (`security-posture.tls-everywhere-internally-not-just-at-the-edge`)
- 🟡 **Mutual TLS (not just one-way TLS) authenticates service identity for internal service-to-service calls, typically via a service mesh.** — §4 Security Posture (`security-posture.mutual-tls-for-internal-service-identity`)
- 🟡 **DNS registrar and TLS certificate authority support/escalation documented.** — §15 Vendor Support & Escalation Matrix (`vendor-support-escalation-matrix.dns-registrar-and-certificate-authority-escalation`)

---

## `node --test` (or the process generally) hangs and never exits

*Also described as: CI times out after tests appear done, test run never exits, process did not exit cleanly, passes alone, hangs in full suite, open handles keeping process alive*

### How do I know if this is happening?

- Run the isolated repro with an explicit timeout and reporter so a hang produces file/test-name context instead of a bare CI timeout: `node --test --test-reporter=spec --test-timeout=15000`.
- Reproduce with one file, then one test name (`--test-name-pattern`) — confirms whether it's one specific test or a teardown-ordering problem across the suite.
- Run with `--import why-is-node-running/include` and send `SIGUSR1` to the printed PID to dump exactly which handle is keeping the process alive, rather than guessing.
- Distinguish "hangs alone" from "only hangs in the full suite" — the latter usually means shared state or a resource opened by an earlier test, not the failing test itself.

### What likely explains it (roughly ranked)

1. An HTTP server (or other listener) started in a test but never closed — `server.close()` called without awaiting the actual `'close'` event.
2. A `setInterval`/`setTimeout` left running, not `.unref()`'d and not cleared in teardown.
3. A DB/Redis/Kafka client, worker thread, child process, or message channel opened by one test and never explicitly disconnected/terminated.
4. Teardown registered in the wrong scope (e.g. a top-level `after` for a resource created inside one individual test) or a teardown hook that throws before it finishes closing anything.

### What to do next

1. Immediate: don't paper over it with a blanket `--test-timeout` bump or a `process.exit()` at the end of the suite — both hide the leak instead of fixing it, and the same handle will eventually cause a production incident, not just a slow test run.
2. Patch teardown in the same scope that created the resource (e.g. `t.after(async () => { clearInterval(id); server.close(); await once(server, 'close'); })`) rather than a shared, generic teardown far from where the resource was opened.
3. Verify the fix by stress-rerunning the isolated repro many times (e.g. 30x) before trusting it, then confirm the full suite exits with code 0 and CI completes with no timeout.
4. If this keeps recurring across the codebase, treat it as a signal to circle back to broader handle hygiene rather than fixing one occurrence at a time.

### Checklist items this draws on

- 🔴 **Graceful shutdown.** — §1 Architecture & Codebase (`architecture-codebase.graceful-shutdown`)
- 🟡 **Objects that internally schedule a recurring timer are explicitly closed/stopped when discarded, not just dereferenced.** — §1 Architecture & Codebase (`architecture-codebase.objects-with-internal-timers-explicitly-closed-when-discarded`)
- 🟡 **Open network, file, and timer handles with no traceable application-level owner are periodically audited.** — §4 Security Posture (`security-posture.orphaned-handles-audited-for-unexplained-resources`)
- 🟡 **Flaky-test detection and quarantine process.** — §9 Testing & Quality Assurance (`testing-quality-assurance.flaky-test-detection-and-quarantine-process`)

---

## Process crashes with "JavaScript heap out of memory"

*Also described as: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory, Ineffective mark-compacts near heap limit, exit code 134, SIGABRT, heap limit reached*

### How do I know if this is happening?

- The log ends with V8's fatal-error lines ("Reached heap limit Allocation failed - JavaScript heap out of memory") and the process exits with code 134. That's V8 hitting its own heap ceiling — different from an OOM kill, which exits 137 with no message.
- Look at `heapUsed` against the heap limit (`v8.getHeapStatistics().heap_size_limit`) in the window before the crash: a steady climb over hours points at unbounded growth, while a sudden jump points at one large allocation.
- Check which heap ceiling was in effect: an explicit `--max-old-space-size` (or `--max-old-space-size-percentage`), or Node's default of roughly half the detected memory.

### What likely explains it (roughly ranked)

1. Unbounded growth — a leak, or an in-memory cache or Map with no size bound — that eventually reaches the ceiling.
2. One request that allocates far more than usual: parsing a very large JSON body, loading an entire result set without pagination, or buffering a whole upload in memory.
3. A heap ceiling set below the service's legitimate working set.

### What to do next

1. Immediate: if one request shape triggers it, cap that input (body-size limits, pagination limits) or disable the feature; a restart only resets the clock for a steady leak.
2. Capture evidence automatically next time: `--heapsnapshot-near-heap-limit=1` writes a heap snapshot as the heap approaches its limit (it needs a writable directory and memory headroom), and `--report-on-fatalerror` writes a diagnostic report with the JavaScript and native stacks. Treat both files as sensitive data.
3. Diagnose steady growth with the two-snapshot comparison from the memory-growth symptom before changing code.
4. Raise the ceiling only once the working set is confirmed to be legitimate, keeping headroom below the container limit for memory outside the heap.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `query_metric` with the dead process's `agentIds` for `used_heap_size` and `heap_size_limit` shows whether the heap climbed steadily or spiked before the crash, and its tombstone in `list_ended_processes` keeps its peak heap used next to its heap limit. A metric rule grouped by process on a low `total_available_size` (the heap's remaining headroom), with a `heap_sampling` or `snapshot` diagnostic, captures evidence automatically before the limit is reached, within a default budget of two diagnostics per app per hour; that evidence is otherwise lost with the process. It doesn't prevent the crash, and a snapshot taken very close to the limit needs memory headroom of its own. From an upcoming N|Solid runtime release, the crash itself arrives as an `exit` event with `exitSignal: "SIGABRT"` and the `FATAL ERROR` text as its error (no JavaScript stack, since the heap is exhausted), so an event rule on `type == "exit" && exitSignal == "SIGABRT"` alerts on it as it happens; under 6.3.10 and earlier it ends as `lost` 15 minutes later.

### Checklist items this draws on

- 🟡 **Node's heap ceiling is explicitly set to fit within the container's actual memory limit.** — §12 Container & Cloud-Native Infrastructure Hardening (`container-cloud-native-infrastructure-hardening.node-heap-ceiling-fit-to-container-memory-limit`)
- 🟡 **A sustained RSS plateau above live heap size is diagnosed via GC tracing and heap-snapshot diffing before being treated as a leak.** — §6 Performance & Scalability (`performance-scalability.rss-plateau-diagnosed-before-treated-as-leak`)
- 🔴 **Request body size limits are explicitly configured on every endpoint, not left at a framework default or disabled.** — §4 Security Posture (`security-posture.request-body-size-limits-enforced`)
- 🟡 **Server-enforced pagination and result limits.** — §8 API Design & Contract Management (`api-design-contract-management.server-enforced-pagination-and-result-limits`)
- 🟡 **Caching strategy for expensive operations.** — §6 Performance & Scalability (`performance-scalability.caching-strategy-for-expensive-operations`)
- 🟡 **Diagnostic artifacts — heap snapshots, core dumps, diagnostic reports — are handled as sensitive data.** — §11 Data Management & Privacy (`data-management-privacy.diagnostic-artifacts-handled-as-sensitive-data`)

---

## Errors or dropped requests on every deploy, scale-in, or restart

*Also described as: 502s during every deploy, connection resets during rollout, exit code 137 on every deploy, pods killed at the end of the grace period, terminationGracePeriodSeconds*

### How do I know if this is happening?

- The errors cluster in the minutes of each rollout or scale-in event rather than appearing organically.
- Check each replaced container's last termination state: exit code 137 without an `OOMKilled` reason means the process was still running when the grace period ended and was killed.
- Check whether `SIGTERM` actually reaches Node: a shell-form `CMD`, or a wrapper script that doesn't `exec` node, delivers it to the shell instead, and Node running as PID 1 with no handler registered ignores it entirely.
- Check the order of events: if the listener closes before the load balancer stops routing to the instance (no readiness failure first, no `preStop` delay), new requests arrive at a closed port.

### What likely explains it (roughly ranked)

1. No `SIGTERM` handling or connection draining, so in-flight requests are cut off.
2. `SIGTERM` never reaches Node (shell-form `CMD`, a wrapper without `exec`, or Node as PID 1), so the process runs until it's killed.
3. The listener closes before the load balancer deregisters the instance.
4. Keep-alive connections are torn down mid-request, or Node's `keepAliveTimeout` is shorter than the load balancer's idle timeout.

### What to do next

1. Immediate: lengthen the grace period and add a short `preStop` delay so the load balancer stops routing before shutdown starts.
2. Make `SIGTERM` reach the process: exec-form `CMD`, `exec` in wrapper scripts, or an init process such as `tini`.
3. Implement draining per the graceful-shutdown item — fail readiness first, stop accepting, finish in-flight requests, then exit — and prove it with the drain integration test.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `list_ended_processes` shows how each replaced process ended: a clean drain is an `exit` with code 0, a `SIGTERM` that ended a process with no handler is an `exit` with code 15 (and, from an upcoming runtime release, `exitSignal: "SIGTERM"`), and a process killed at the end of the grace period sends no exit event and is listed with `ending: "lost"` 15 minutes later. A spike in the `http_server_abort_count` rate at each rollout measures how many requests were cut off. It can't see the load balancer's routing.

### Checklist items this draws on

- 🔴 **Graceful shutdown.** — §1 Architecture & Codebase (`architecture-codebase.graceful-shutdown`)
- 🟡 **Node’s HTTP server keep-alive and headers timeout are tuned correctly relative to the upstream load balancer.** — §6 Performance & Scalability (`performance-scalability.keepalive-headers-timeout-tuned-to-load-balancer`)
- 🔴 **Health check endpoints.** — §10 Observability: Monitoring, Logging & Alerting (`observability-monitoring-logging-alerting.health-check-endpoints`)
- 🔴 **Every available CPU core serves traffic, not just one.** — §6 Performance & Scalability (`performance-scalability.multi-core-utilization`)
- 🟡 **Progressive delivery.** — §13 Deployment & Release Engineering (`deployment-release-engineering.progressive-delivery`)

---

## High p99 latency while average CPU looks low

*Also described as: tail latency spikes, slow requests but CPU is fine, CPU throttling, p99 much worse than p50*

### How do I know if this is happening?

- Check container CPU throttling (`container_cpu_cfs_throttled_seconds_total`): a CPU limit can be exhausted in short bursts while the average looks low, and GC helper threads and the libuv threadpool count against the same quota.
- Compare event-loop delay percentiles (for example from `perf_hooks.monitorEventLoopDelay()`) with the average: short synchronous bursts show up in p99 but vanish in averages.
- Check the database connection pool's acquire time: a slow query runs in the database, so the event loop and CPU stay idle while requests wait for a connection.
- Check GC pause percentiles and threadpool-bound operations (DNS lookups, password hashing, compression) for their own latency.
- Check how many workers each container runs: `os.cpus().length` reports the host's cores, not the container's CPU allocation.

### What likely explains it (roughly ranked)

1. CPU throttling under a container CPU limit.
2. Slow queries (often a missing index) holding pooled connections, so requests queue for a connection while the process itself is idle.
3. More cluster workers than the CPU the container is allocated, sized from the host's core count.
4. Short synchronous bursts or GC pauses that only the tail sees.
5. Queueing on the libuv threadpool (default size 4) behind `dns.lookup`, `crypto`, or `zlib` work.

### What to do next

1. Immediate: to confirm throttling, raise the CPU limit (or remove it while keeping the CPU request) and watch whether p99 recovers.
2. Size workers from the CPU actually allocated (prefer `os.availableParallelism()` over `os.cpus().length`, and check it against the quota).
3. Profile during the slow window to find synchronous hot spots, and size the threadpool deliberately if threadpool-bound operations are queueing.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** `query_metric` for `http_server` (p99), `loop_estimated_lag`, `gc_dur_us` (p99), and `dns` (p99) over the same window separates a blocked event loop from GC pauses from DNS or threadpool queueing, and a rising `ctx_switch_involuntary_count` rate points at CPU contention or throttling. It doesn't read the container's CPU quota or throttling.

### Checklist items this draws on

- 🔴 **Every available CPU core serves traffic, not just one.** — §6 Performance & Scalability (`performance-scalability.multi-core-utilization`)
- 🟡 **The libuv threadpool size is sized deliberately, not left at Node's default of 4.** — §6 Performance & Scalability (`performance-scalability.libuv-threadpool-sized-deliberately`)
- 🟡 **Autoscaling triggers on event-loop delay or a Node-aware custom metric, not raw CPU utilization alone.** — §6 Performance & Scalability (`performance-scalability.autoscaling-triggers-on-event-loop-delay-not-cpu-alone`)
- 🔴 **Resource requests and limits set on every container.** — §12 Container & Cloud-Native Infrastructure Hardening (`container-cloud-native-infrastructure-hardening.resource-requests-and-limits-set-on-every-container`)
- 🔴 **Asynchronous exclusivity in the request path.** — §1 Architecture & Codebase (`architecture-codebase.asynchronous-exclusivity-in-the-request-path`)
- 🟡 **Node's DNS resolution behavior is understood and accounted for when a hostname is expected to support failover or load distribution.** — §6 Performance & Scalability (`performance-scalability.dns-resolution-behavior-understood-for-failover`)
- 🟡 **Hot-path queries are index-backed, checked against real query plans.** — §6 Performance & Scalability (`performance-scalability.hot-path-queries-index-backed-and-plan-checked`)
- 🔴 **Connection pooling for all datastores.** — §6 Performance & Scalability (`performance-scalability.connection-pooling-for-all-datastores`)

---

## Service fails to start after a Node.js or dependency upgrade

*Also described as: NODE_MODULE_VERSION mismatch, was compiled against a different Node.js version, ERR_REQUIRE_ESM, ERR_REQUIRE_ASYNC_MODULE, ERR_PACKAGE_PATH_NOT_EXPORTED, error:0308010C:digital envelope routines::unsupported, invalid ELF header, version GLIBC_2.28 not found, version GLIBCXX_3.4.30 not found*

### How do I know if this is happening?

- A `NODE_MODULE_VERSION` error or "was compiled against a different Node.js version" means a native addon was built for another Node version; "invalid ELF header" means it was built for another platform or architecture.
- A "version not found" error naming a `GLIBC_` or `GLIBCXX_` symbol means the Node.js binary or a prebuilt addon was built for a newer C library than this OS has: compare `ldd --version` with the highest versions `objdump -T` shows the file needs.
- `ERR_REQUIRE_ESM` means CommonJS code is `require()`-ing an ES-module-only package on a Node version that can't do that; `ERR_REQUIRE_ASYNC_MODULE` means the required ES module uses top-level `await`.
- `ERR_PACKAGE_PATH_NOT_EXPORTED` means code imports a path the package's `exports` map doesn't expose; `error:0308010C` means a build tool is using a hash algorithm OpenSSL 3 no longer enables by default.
- Confirm which Node version is actually running versus the one the image or lockfile was built with.

### What likely explains it (roughly ranked)

1. `node_modules` built on a different Node version, OS, or architecture and copied into the image instead of being installed in it.
2. A Node.js line or prebuilt native addon whose platform floor (glibc, libstdc++) is newer than the production OS, often arriving through a dependency bump rather than a Node.js upgrade.
3. A dependency that became ES-module-only, required from CommonJS.
4. A dependency's `exports` map blocking a deep import that used to work.
5. Build tooling too old for OpenSSL 3, or a deprecated Node API removed in the new major.

### What to do next

1. Immediate: roll back the runtime or base-image change that triggered it.
2. Install dependencies inside the final image's build stage (or rebuild native addons there) rather than copying `node_modules` across versions or architectures.
3. If the OS can't run the Node.js line or addon at all, rebuilding won't help: upgrade the OS, move to a newer container base image, or plan a bridge, as `vendor-support-escalation-matrix.node-and-os-support-windows-overlap` describes.
4. Fix module interop (dynamic `import()` from CommonJS, or move the entry point to ESM), stop relying on unexported deep paths, and update build tooling for OpenSSL 3.
5. Treat the next major upgrade as a planned change with a native-addon inventory and a staging run, not a base-image bump.

### How NodeSource helps

✅ **NodeSource: NodeSource Services (assist):** NodeSource's Node.js LTS Upgrade & Modernization service covers this: dependency upgrade guides, codemods for deprecated APIs, a native-addon recompilation plan, a phased migration roadmap, and optional temporary security support while the move happens. The `ns-node-upgrade` skill plans an upgrade on demand, NCM's `uses-deprecated-node-apis` score flags dependencies likely to break on a new major, and N|Solid's `list_apps` and `list_runtimes` show a fleet running mixed Node.js versions, with each version's end of life. None of it fixes the build for you.

### Checklist items this draws on

- 🟡 **If any native addon exists anywhere in the dependency tree, its compatibility is verified across Node.js version bumps, not assumed.** — §1 Architecture & Codebase (`architecture-codebase.native-addon-abi-compatibility-verified-across-node-upgrades`)
- 🔴 **Node.js version pinned.** — §1 Architecture & Codebase (`architecture-codebase.node-js-version-pinned`)
- 🟡 **tsconfig.json's compiler target and module settings are kept consistent with the deployed Node.js version and package.json's module type.** — §1 Architecture & Codebase (`architecture-codebase.tsconfig-package-json-node-version-consistency`)
- 🟡 **package.json's published entry points and tsconfig's build output are validated to actually match what a consumer or runtime will load.** — §1 Architecture & Codebase (`architecture-codebase.package-json-tsconfig-build-output-validated`)
- 🔴 **Multi-stage Docker builds.** — §13 Deployment & Release Engineering (`deployment-release-engineering.multi-stage-docker-builds`)
- 🟡 **Node.js and OS support windows overlap, native addons included.** — §15 Vendor Support & Escalation Matrix (`vendor-support-escalation-matrix.node-and-os-support-windows-overlap`)

---

## Process crashes with no JavaScript stack trace (segfault or abort)

*Also described as: Segmentation fault, SIGSEGV, exit code 139, core dumped, Aborted, crash with no error in the logs*

### How do I know if this is happening?

- The process exits with code 139 (SIGSEGV) — or 134 (SIGABRT) without a V8 heap message — and no JavaScript error or stack reaches the logs.
- Check whether a native addon or the Node version changed recently, and which native addons are in the dependency tree at all.
- Check whether the crash follows a specific input or workload, which points at a native addon code path.

### What likely explains it (roughly ranked)

1. A bug or ABI mismatch in a native addon.
2. A prebuilt native binary for the wrong platform variant (for example glibc versus musl on Alpine).
3. Native memory exhaustion or corruption inside an addon.
4. Rarely, a Node.js or V8 bug.

### What to do next

1. Immediate: roll back the most recent native addon or Node.js upgrade.
2. Capture evidence next time: `--report-on-fatalerror` writes a diagnostic report with the native stack, and enabling core dumps (`ulimit -c unlimited` plus the host's core pattern) keeps the full process state for `lldb`/`gdb` analysis. Both contain sensitive data.
3. Reproduce with the exact production image, isolate the addon, and report it upstream with the core or report attached (after redaction review).

### How NodeSource helps

✅ **NodeSource: NodeSource Services (assist):** Analyzing a core dump from a native crash takes native-debugging skills many JavaScript teams don't have. NodeSource's Enterprise support (24x7, with a personalized support engineer) is an escalation path for this kind of crash. It's support, not tooling you run yourself.

### Checklist items this draws on

- 🟡 **If any native addon exists anywhere in the dependency tree, its compatibility is verified across Node.js version bumps, not assumed.** — §1 Architecture & Codebase (`architecture-codebase.native-addon-abi-compatibility-verified-across-node-upgrades`)
- 🔴 **Multi-stage Docker builds.** — §13 Deployment & Release Engineering (`deployment-release-engineering.multi-stage-docker-builds`)
- 🔴 **Evidence is preserved (isolated, snapshotted) before a compromised or anomalous system is remediated, restarted, or redeployed.** — §14 Incident Response & Disaster Recovery (`incident-response-disaster-recovery.evidence-preservation-before-remediation`)
- 🟡 **Diagnostic artifacts — heap snapshots, core dumps, diagnostic reports — are handled as sensitive data.** — §11 Data Management & Privacy (`data-management-privacy.diagnostic-artifacts-handled-as-sensitive-data`)
- 🔴 **Node.js runtime support vendor identified.** — §15 Vendor Support & Escalation Matrix (`vendor-support-escalation-matrix.node-js-runtime-support-vendor-identified`)

---

## A vulnerability in a shipped version is being actively exploited

*Also described as: CVE added to the known exploited vulnerabilities catalog, KEV match on a dependency we ship, zero-day in a bundled dependency, exploited vulnerability in our Electron app, do we have to report this within 24 hours*

### How do I know if this is happening?

- Confirm what "actively exploited" rests on: a known-exploited catalog listing, a vendor advisory stating in-the-wild exploitation, or your own incident evidence. A proof of concept or a high CVSS score alone doesn't count, and the distinction decides whether a regulatory clock is running.
- Find every affected version still in the field by querying each supported release's SBOM for the component and version range, not just the current lockfile. For a backend, check what's actually deployed, since running processes can differ from the repository.
- Check whether the vulnerable code path is reachable in your product. That shapes the mitigation and the report's content, but whether an unreachable component still makes a vulnerability reportable is a legal call: record the analysis and let the reportability owner decide.
- Write down when you became aware. Under the Cyber Resilience Act the 24-hour early warning runs from that moment, not from when triage finishes.

### What likely explains it (roughly ranked)

1. A dependency (direct, transitive, or the Chromium and Node.js an Electron app bundles) was disclosed and then exploited after the version shipped. This is the common case: a release that passed every scan can become exploitable later.
2. Users are stuck on old versions because automatic updates are off, broken, or bundled with feature changes they postpone.
3. The product's own code has a flaw that an attacker found before a researcher did.

### What to do next

1. Immediate: hand the finding, with its awareness time, to the reportability owner. If it is a product with digital elements on the EU market (the Cyber Resilience Act's scope), the early warning is due through ENISA's Single Reporting Platform within 24 hours; it doesn't need a fix to be ready.
2. Mitigate server-side first where you can (block the exploit path at the backend or edge, or disable the affected feature with a flag), since that protects every client version at once.
3. Cut a security-only release from the shipped version's maintenance branch, signed, delivered through the automatic-update channel, with an advisory naming affected versions and what users should do.
4. Tell affected users through the prepared channel, including those on versions the update path cannot reach.
5. Follow up on the clock: the vulnerability notification within 72 hours, and the final report within 14 days of the fix being available. Watch the update-adoption metric until the vulnerable share falls below target.
6. Permanent fix: record why intake did or didn't flag the finding as reportable in time, and track the gap as a post-incident action.

### How NodeSource helps

✅ **NodeSource: N|Solid (partial):** For the backend half of a product, `list_vulnerabilities` with `where: "CVE-2026-1234" in aliases` finds the advisory in every app whose running processes have it installed, with its evidence (installed, loaded, or running: seen in a CPU profile), and `get_vulnerability` lists the processes that have each copy and the dependency chain that brings it in, so "which running backends carry this CVE" is one query; the `ns-analyze-vulnerabilities` skill runs that analysis on demand. A finding whose CVE is in CISA's Known Exploited Vulnerabilities catalog carries `knownExploited`, with when CISA listed it and whether ransomware campaigns use it, so `where: knownExploited` lists them, and `vulnerability_data` shows when that catalog last synced. It doesn't read the EU Vulnerability Database, see installed clients (an Electron app or CLI on users' machines), or file or draft the regulatory report, and a CVE missing from CISA's catalog may still be actively exploited, so check the other sources above before deciding whether the clock is running.

### Checklist items this draws on

- 🔴 **Actively exploited vulnerabilities and severe incidents in a shipped product can be reported to the EU within 24 hours.** — §14 Incident Response & Disaster Recovery (`incident-response-disaster-recovery.actively-exploited-vulnerability-reported-within-24-hours`)
- 🟡 **Installed clients get security updates automatically by default, verify their signature, and can get them without feature changes.** — §13 Deployment & Release Engineering (`deployment-release-engineering.client-security-updates-automatic-signed-and-separable`)
- 🟡 **Each product declares a support period with an end date, and every supported line can ship a fix on a runtime that still gets security fixes.** — §16 Compliance & Governance (`compliance-governance.support-period-declared-and-kept-on-a-supported-runtime`)
- 🔴 **SBOM (Software Bill of Materials) generated per release.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.sbom-software-bill-of-materials-generated-per-release`)
- 🟡 **Vulnerability findings are triaged by reachability — whether the vulnerable code path is actually invoked by this application — not just presence in the dependency tree.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.vulnerability-triage-by-reachability`)
- 🔴 **Automated vulnerability scanning in CI.** — §5 Dependency & Supply Chain Security (`dependency-supply-chain-security.automated-vulnerability-scanning-in-ci`)
- 🟡 **A defined incident command structure for security incidents specifically names who can isolate systems, engage outside counsel/forensics, and communicate externally.** — §14 Incident Response & Disaster Recovery (`incident-response-disaster-recovery.security-incident-command-structure-defined`)
