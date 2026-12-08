<!-- GENERATED FILE — do not edit directly. Edit glossary.yaml and run `npm run build:glossary`. -->

# Glossary

Short definitions for terms used throughout this checklist — runtime internals (RSS, Heap, Event Loop), security/compliance shorthand (GDPR, OWASP, SBOM), and architecture patterns (CQRS, Saga, Outbox). Each entry links to an authoritative external reference where one exists. This is a companion reference, not a replacement for the linked documentation — definitions here are intentionally short.

---

## Categories

- [AI Agents & Automation](#ai-agents--automation)
- [API Contracts](#api-contracts)
- [Authentication & Authorization](#authentication--authorization)
- [Compliance & Governance](#compliance--governance)
- [Containers & Infrastructure](#containers--infrastructure)
- [CPU & Performance](#cpu--performance)
- [Data & Privacy](#data--privacy)
- [Database](#database)
- [Dependency & Supply Chain](#dependency--supply-chain)
- [Deployment & Release](#deployment--release)
- [Disaster Recovery](#disaster-recovery)
- [Documentation](#documentation)
- [Event Loop & Concurrency](#event-loop--concurrency)
- [Incident Response](#incident-response)
- [Input Validation](#input-validation)
- [Memory](#memory)
- [Messaging & Queues](#messaging--queues)
- [Module Tooling](#module-tooling)
- [Networking](#networking)
- [Observability: Metrics & Tracing](#observability-metrics--tracing)
- [Testing & QA](#testing--qa)
- [TLS & Cryptography](#tls--cryptography)

---

## AI Agents & Automation

### MCP (Model Context Protocol)

An open protocol for connecting AI agents to external tools and data sources through a standardized interface ('MCP servers' exposing 'tools' an agent can call). This checklist's `verify_hook` fields frequently name a specific MCP tool call as the concrete way an agent proves an observability mechanism is alive.

- [Model Context Protocol specification](https://modelcontextprotocol.io/)

---

## API Contracts

### API Gateway

A single entry point that sits in front of one or more backend services, commonly handling routing, rate limiting, authentication, and request/response transformation in one place — a natural location to centralize cross-cutting edge concerns (CORS, security headers) that must be identical across every publicly-reachable service.

### BFF (Backend-for-Frontend)

A backend layer built to serve one specific frontend's needs (mobile vs. web, say), aggregating and adapting calls to underlying services to avoid the over-/under-fetching a one-size-fits-all API produces. Exists to adapt, not to accumulate its own copy of business logic — once a validation rule or a calculation lives in both the BFF and the service it fronts, they drift like any other duplicated-logic pattern.

- [Sam Newman: Pattern: Backends For Frontends](https://samnewman.io/patterns/architectural/bff/)

### GraphQL

A query language and runtime for APIs where the client specifies exactly what data it needs in one request, rather than the server dictating a fixed response shape per endpoint. Its flexibility is also its own denial-of-service surface: a deeply nested or highly repetitive query can fan out into exponentially many resolver calls unless the server enforces query depth/complexity limits.

- [GraphQL specification](https://spec.graphql.org/)

### Idempotency

A property of an operation: running it more than once has the same effect as running it once. Essential for anything a client or queue consumer might retry (payment capture, order creation) — typically implemented via an idempotency key, a natural unique constraint, or an upsert.

---

## Authentication & Authorization

### JWT (JSON Web Token)

A compact, signed token format commonly used to carry authentication/authorization claims. Must be verified (signature checked against the expected algorithm) on every request — never trust an unverified token or one claiming `alg: none`, and use a timing-safe comparison for any raw secret/token comparison to avoid a timing side-channel.

- [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519)

### OAuth

An authorization framework letting a user grant a third-party application limited access to their resources on another service, without sharing their password. A connected OAuth app is a standing access grant — an over-scoped one given to a convenience tool years ago is exactly as much a risk as a human account with stale permissions, and should be reviewed on the same cadence.

- [OAuth 2.0 specification](https://oauth.net/2/)

### PKCE (Proof Key for Code Exchange)

An OAuth 2.0 extension (RFC 7636) that prevents an intercepted authorization code from being redeemed by an attacker — the client generates a random secret, sends only its hash in the initial authorization request, and must present the original secret when exchanging the code for a token. Required for all public clients (SPAs, mobile/native apps) that can't safely hold a client secret, and recommended universally under OAuth 2.1 regardless of client type.

- [RFC 7636: Proof Key for Code Exchange](https://www.rfc-editor.org/rfc/rfc7636)

---

## Compliance & Governance

### Cyber Resilience Act (CRA)

The EU regulation (Regulation (EU) 2024/2847) setting cybersecurity requirements for products with digital elements made available on the EU market, including their remote data processing. It entered into force on 10 December 2024; its reporting obligations for actively exploited vulnerabilities and severe incidents apply from 11 September 2026, and most other obligations (essential requirements, support periods, conformity assessment) from 11 December 2027. Pure SaaS that isn't the remote data processing of such a product is generally outside its scope.

- [European Commission: Cyber Resilience Act](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)
- [EUR-Lex: Regulation (EU) 2024/2847](https://eur-lex.europa.eu/eli/reg/2024/2847/oj/eng)

### ENISA Single Reporting Platform

The EU platform, run by ENISA, through which manufacturers file Cyber Resilience Act notifications of actively exploited vulnerabilities and severe incidents, reaching the coordinating CSIRT and ENISA at the same time.

- [European Commission: CRA reporting obligations](https://digital-strategy.ec.europa.eu/en/policies/cra-reporting)

### ISO 27001

An international standard for information security management systems (ISMS). Certification requires demonstrating a systematic risk-management and control process, not just individual technical controls in isolation.

- [ISO/IEC 27001 overview](https://www.iso.org/standard/27001)

### OWASP Top 10

A community-maintained, regularly-updated list of the ten most critical web application security risk categories (the current edition is 2025). A widely-used reference point for security programs, not a regulation or a certification — this checklist's `owasp_top_10` facet tags items against the 2025 edition's categories.

- [OWASP Top 10 (2025)](https://owasp.org/Top10/2025/)

### PCI-DSS

The Payment Card Industry Data Security Standard — a contractual requirement imposed by the card networks (not a statute) on anyone storing, processing, or transmitting cardholder data; this checklist lists it among regulatory frameworks because compliance is mandatory for anyone in scope. Serving every card field from the payment provider — a hosted payment page or a provider-hosted iframe — instead of handling raw card numbers directly qualifies most applications for its lightest self-assessment tier (SAQ A); card fields rendered by your own page's JavaScript usually mean SAQ A-EP, even if they post straight to the provider.

- [PCI Security Standards Council](https://www.pcisecuritystandards.org/)

### Product with digital elements

The Cyber Resilience Act's term for the software or hardware it regulates, including its remote data processing: a desktop, mobile, or CLI application, a commercially supplied library, or a connected device, whether sold as a final product or as a component placed on the market separately.

- [European Commission: Cyber Resilience Act](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)

### Remote data processing

Under the Cyber Resilience Act, data processing at a distance whose software the manufacturer designed and developed (or had developed under its responsibility), and without which the product with digital elements could not perform one of its functions — for example, the backend an Electron app needs to sync. A backend like that is in scope as part of the product; a website that supports no product function is not.

- [European Commission: Cyber Resilience Act](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)

### SOC 2

A voluntary attestation (not a certification, and not a law) that an independent auditor examined an organization's controls against the AICPA's Trust Services Criteria. A Type II report specifically attests controls operated correctly *throughout a period*, not just at a point in time — which is why retained evidence, not just a currently-working control, matters for it.

- [AICPA: SOC 2 overview](https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2)

### Support period

Under the Cyber Resilience Act, the period, at least five years unless the product is expected to be in use for less, during which a manufacturer must handle a product's vulnerabilities effectively and ship security updates. The end date (at least month and year) must be clear at the time of purchase.

- [European Commission: Cyber Resilience Act](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act)

### WCAG

The Web Content Accessibility Guidelines — the technical standard most accessibility rules point to when defining what "accessible" means in practice. In the EU, the EN 301 549 standard incorporates WCAG 2.1 AA for web content; in the US, no regulation sets a web standard for private businesses under ADA Title III, and WCAG is the usual reference. Automated scanners catch a meaningful subset of WCAG violations; a manual screen-reader/keyboard-only pass is still needed for the rest.

- [WCAG 2.2 specification](https://www.w3.org/TR/WCAG22/)

---

## Containers & Infrastructure

### cgroup (Control Group)

A Linux kernel feature that limits and accounts for resource usage (CPU, memory) for a group of processes — what a container's memory/CPU limit is actually implemented with. A real, version-specific gotcha: an older Node/libuv combination can fail to detect a cgroup v2 memory limit at all, sizing V8's heap for the host's full memory instead of the container's actual limit.

### File descriptor limit

The per-process cap on open files, sockets, and pipes. Node raises its own soft limit to the hard limit at startup, so the hard limit — set by the container runtime or host, not the image — is what actually caps it; running out produces `EMFILE` errors and failed connections.

### Kubernetes

A container orchestration platform that schedules, scales, and manages containerized workloads across a cluster of machines — handling restarts, rolling deploys, service discovery, and resource limits. Several checklist items reference Kubernetes-specific mechanics directly (liveness/readiness probes, NetworkPolicies, resource requests/limits).

- [Kubernetes documentation](https://kubernetes.io/docs/home/)

### Liveness, readiness, and startup probes

Orchestrator health checks with different consequences: a failing liveness probe restarts the container, a failing readiness probe only stops routing traffic to it, and a startup probe holds both off until a slow-starting process is up. Checking a downstream dependency in the liveness probe turns a brief dependency blip into restarts across the fleet.

- [Kubernetes: liveness, readiness, and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)

### Sidecar

A helper container deployed alongside a main application container in the same pod, handling a cross-cutting concern (proxying network traffic for a service mesh, shipping logs, terminating TLS) without that logic living inside the application's own code.

---

## CPU & Performance

### Cold Start

The extra latency incurred when a serverless platform has to initialize a new execution environment (load the runtime, run module-level code) before it can handle a request, as opposed to reusing an already-warm one. Can be fine in a demo and a timeout under a real traffic spike.

### Flamegraph (CPU profile)

A visualization of sampled call stacks from a CPU profile, where each bar's width is the share of CPU time spent in that function and its callees. It shows where CPU time goes, not time spent waiting on I/O.

- [Node.js docs: --cpu-prof](https://nodejs.org/api/cli.html#--cpu-prof)

---

## Data & Privacy

### CCPA/CPRA

California's data-privacy law (CCPA, 2018), as amended by the CPRA (approved by voters in 2020, in effect since 2023), granting California residents rights broadly similar to GDPR's (access, deletion, correction, opt-out of sale/sharing). Its regulations require a business that sells or shares personal information to honor browser-level opt-out signals like Global Privacy Control.

- [California Privacy Protection Agency](https://cppa.ca.gov/)

### DPIA (Data Protection Impact Assessment)

A formal assessment of privacy risk that GDPR (Art. 35) requires before processing likely to result in a high risk to people, such as extensive profiling that significantly affects them or large-scale processing of sensitive data. Each supervisory authority publishes a list of further cases.

- [GDPR Art. 35](https://gdpr-info.eu/art-35-gdpr/)

### GDPR (General Data Protection Regulation)

The EU's comprehensive data-protection law, in effect since 2018. Grants data subjects rights (access, deletion, portability, rectification), requires a lawful basis for processing personal data, and carries specific deadlines — a 72-hour breach-notification window (Art. 33) and a response deadline for data-subject requests — one month, extendable by two (Art. 12(3)) — chief among them.

- [Official GDPR text](https://gdpr-info.eu/)

### HIPAA

The US federal law governing protected health information (PHI). Its Security Rule's technical safeguards (45 CFR §164.312 — access control, audit controls, integrity, authentication, transmission security) map to several items in this checklist. Encryption is an addressable specification there, not an outright requirement, so a covered entity or business associate uses it or documents why an equivalent measure is reasonable.

- [HHS: HIPAA Security Rule](https://www.hhs.gov/hipaa/for-professionals/security/index.html)

### Multi-Tenancy

An architecture where one application instance serves multiple independent customers ('tenants') whose data must stay isolated from each other. Isolation strength (shared-schema, schema-per-tenant, database-per-tenant) is a deliberate tradeoff between operational cost and blast radius if isolation ever fails.

### PII (Personally Identifiable Information)

Any data that could identify a specific individual — name, email, government ID, precise location, and more depending on jurisdiction. The category of data GDPR, CCPA/CPRA, and similar laws regulate the collection, storage, and processing of; distinct from PHI (protected health information), which HIPAA governs specifically.

---

## Database

### Connection Pool

A bounded set of reusable connections to a datastore, maintained so requests don't each pay the cost of opening a fresh connection. Needs sane min/max/idle-timeout settings sized to the deployment, and — where the underlying driver uses it (most pure-JavaScript drivers such as `pg`, `mysql2`, and the MongoDB driver don't; native bindings may) — accounts for the libuv threadpool, since a pool larger than the threadpool servicing its async calls doesn't help once the threadpool itself is the bottleneck.

### CQRS (Command Query Responsibility Segregation)

An architecture that splits the write model (commands) from the read model (queries) into separate representations, often paired with event sourcing. The read model is a derived projection — rebuildable from the source of truth — not itself the source of truth.

### Event Sourcing

An architecture where every state change is stored as an immutable, append-only event, and current state is derived by replaying events rather than being stored directly. Requires an explicit schema-evolution strategy, since old events must remain readable indefinitely.

### N+1 Query

A database anti-pattern: fetching a list (1 query), then issuing one additional query per item in that list (N more) to load related data, instead of a single JOIN or batch-load. Query count scales with result-set size, so it looks fine in development and becomes a real latency/connection-pool problem in production.

### Query plan (EXPLAIN)

The steps a database's planner picks to run a query, shown by `EXPLAIN`: which indexes it uses, and whether it reads a whole table (a sequential or full table scan) instead. `EXPLAIN ANALYZE` runs the query and reports actual times, so use it against a copy for writes. A plan that was fine at launch can flip to a full scan as a table grows.

- [PostgreSQL docs: Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)

---

## Dependency & Supply Chain

### Actively exploited vulnerability

A vulnerability with reliable evidence that a malicious actor is using it, not just that it's exploitable in principle or has a public proof of concept. CISA's Known Exploited Vulnerabilities (KEV) catalog and the exploited list in ENISA's EU Vulnerability Database track them; under the Cyber Resilience Act, a manufacturer that becomes aware of one in its product has 24 hours to send an early warning.

- [CISA: Known Exploited Vulnerabilities catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)
- [ENISA: EU Vulnerability Database](https://euvd.enisa.europa.eu/)

### Build provenance

Verifiable metadata stating how and from what source an artifact was built — which repository, commit, and build system produced it. npm packages can carry provenance attestations (checked with `npm audit signatures`), and SLSA defines levels of provenance assurance for build pipelines.

- [npm docs: generating provenance statements](https://docs.npmjs.com/generating-provenance-statements)
- [SLSA](https://slsa.dev/)

### CVE (Common Vulnerabilities and Exposures)

A publicly disclosed, uniquely-identified software vulnerability. A dependency having a CVE means a known flaw exists in it somewhere — not necessarily that the vulnerable code path is reachable or executing in a given application, which is what reachability analysis exists to determine.

- [CVE Program](https://www.cve.org/)

### Lockfile

The file (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`) that records the exact resolved version of every direct and transitive dependency. Committed and installed with a clean-install command (`npm ci`), it makes every environment install the same tree instead of whatever the version ranges in `package.json` resolve to that day.

- [npm docs: package-lock.json](https://docs.npmjs.com/cli/configuring-npm/package-lock-json)

### NCM (NodeSource Certified Modules)

NodeSource's per-package scoring for npm dependencies: known vulnerabilities, license compliance, risk signals from static analysis of the package (install scripts, native builds, `eval` use, unsafe regexes, unhandled promises), and quality signals. It analyzes package contents; it doesn't monitor running applications.

- [NCM documentation](https://docs.nodesource.com/)

### Node.js permission model

Node's built-in mechanism (`--permission`, stable since Node 22.13/23.5) for denying file-system, child-process, worker-thread, native-addon, WASI, and inspector access unless explicitly granted with `--allow-*` flags. Network restriction and a non-enforcing audit mode arrived in Node 25. It's defense in depth, not a hard sandbox: symlinks and existing file descriptors can bypass it.

- [Node.js docs: permissions](https://nodejs.org/api/permissions.html)

### npm lifecycle (install) scripts

Scripts a package declares (`preinstall`, `install`, `postinstall`) that the package manager runs during installation with the installer's privileges — the most common way malicious package versions execute code. Current npm and pnpm releases block dependencies' scripts by default unless the package is on an allowlist.

- [npm docs: scripts](https://docs.npmjs.com/cli/using-npm/scripts)

### Reachability analysis

Determining whether a vulnerable function in a dependency is actually called by the application, rather than just present in its dependency tree. It's stronger evidence than "the package is installed" or "the package is deployed with the running service", and it's what separates an urgent finding from one that can wait.

### SBOM (Software Bill of Materials)

A machine-readable inventory of every direct and transitive dependency in a piece of software, typically in CycloneDX or SPDX format. Required (covering at least top-level dependencies, in the technical documentation) for products under the EU Cyber Resilience Act from 11 December 2027, often requested by US federal agencies (Executive Order 14028 made SBOMs a federal expectation, and since OMB memorandum M-26-05 in January 2026 each agency sets its own software-assurance requirements, which may include one by contract), and useful generally for knowing exactly what shipped in a given release.

- [CISA: SBOM resources](https://www.cisa.gov/sbom)

---

## Deployment & Release

### Blast Radius

How much of a system is affected when a specific change or failure goes wrong. Limiting it — via feature flags, canary releases, or bulkheads — turns "revert everything" into "turn off the one thing that broke."

### Blue-Green Deployment

A release strategy running two identical production environments ('blue' and 'green'), with only one live at a time — a new version deploys to the idle environment, gets validated, and traffic cuts over all at once. Rollback is fast (cut traffic back) but, unlike a canary, doesn't limit blast radius during the validation window itself.

### Canary Release

A progressive-delivery strategy: route a small fraction of production traffic to a new version, compare its error rate/latency against the stable version, and automatically roll back if it regresses — instead of shipping a change to 100% of traffic at once.

### LTS and end-of-life (Node.js release lines)

Node.js release lines move from Current to Long-Term Support, which receives fixes (including security fixes) for a defined period, and then to end-of-life, after which the project ships no fixes at all. Under the schedule announced in March 2026, one major is released per year and every major becomes LTS.

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)

### Serverless

A deployment model (AWS Lambda, Cloud Functions, and similar) where the platform manages the running process entirely — you deploy a function, not a server. Comes with two structural constraints application code can't opt out of: cold-start latency when a fresh execution environment has to initialize, and a hard per-invocation execution-time ceiling the platform enforces regardless of how well-optimized the code is.

---

## Disaster Recovery

### RTO/RPO

Recovery Time Objective (how long until service is restored after a disaster) and Recovery Point Objective (how much data loss, measured in time, is acceptable). Both need to be defined targets, not discovered for the first time during an actual disaster.

### WORM Storage (Write Once, Read Many)

Storage configured so that, once written, an object can't be deleted or modified until a set retention period expires — even by an account with otherwise-full access. The mechanism backup immutability actually depends on: a backup an attacker with production credentials could delete isn't a real recovery path against ransomware.

---

## Documentation

### ADR (Architecture Decision Record)

A short, versioned document capturing one consequential, hard-to-reverse decision — what was decided, what alternatives were considered, and why — so the reasoning survives past the people who made the call. This checklist requires several specific decisions (package manager choice, monorepo-vs-polyrepo, multi-tenant isolation model) resolve to a *named, findable* ADR, not just a general practice of writing them.

- [Michael Nygard: Documenting Architecture Decisions (the original ADR proposal)](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)

---

## Event Loop & Concurrency

### Active handles

Long-lived libuv resources — sockets, servers, file watchers, child processes — that keep the event loop (and so the process) alive. A count that keeps growing usually means resources aren't being closed; note that all JavaScript timers share a single libuv handle, so timer leaks don't show up in this count.

- [Node.js docs: process.getActiveResourcesInfo()](https://nodejs.org/api/process.html#processgetactiveresourcesinfo)

### ELU (Event Loop Utilization)

The fraction of time the event loop spent doing work versus idle/waiting, as a ratio from 0 to 1. Unlike host CPU percentage, ELU isolates the specific signal for 'is the event loop itself the bottleneck' — useful because a saturated event loop and a saturated CPU core aren't always the same problem.

- [Node.js docs: perf_hooks.eventLoopUtilization()](https://nodejs.org/api/perf_hooks.html#performanceeventlooputilizationutilization1-utilization2)

### Event Loop

Node's single-threaded mechanism for handling concurrent I/O without blocking — it processes callbacks, timers, and I/O completions in phases, one at a time. A synchronous, CPU-bound operation anywhere in application code blocks it for every concurrent request until that operation finishes.

- [Node.js docs: the event loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)

### Event-loop delay (lag)

How late the event loop runs a task compared with when it was scheduled — a direct measure of how long synchronous work, GC pauses, or saturation are holding up everything else in the process. Its percentiles (from `perf_hooks.monitorEventLoopDelay()`) matter more than its average, since short blocking bursts only show up in the tail.

- [Node.js docs: perf_hooks.monitorEventLoopDelay()](https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions)

### libuv

The C library underlying Node's event loop and async I/O, including the threadpool used for filesystem operations, DNS lookups via `dns.lookup` (though not `dns.resolve*()`, which uses the `c-ares` library Node bundles and never touches the threadpool), and some crypto/zlib calls that don't have native async OS support.

- [libuv documentation](https://docs.libuv.org/en/v1.x/)

### libuv Threadpool

A fixed-size pool of OS threads (default 4) that libuv uses for operations without native async support — most of `fs`'s async API, `dns.lookup`, and some `crypto`/`zlib` calls. A small pool means unrelated work queues behind whatever's already running, showing up as latency with flat event-loop delay (process CPU may still rise, since hashing and compression run on these threads) — a different failure signature from event-loop blocking. The pool is per process, shared by all of its worker threads.

- [Node.js docs: UV_THREADPOOL_SIZE](https://nodejs.org/api/cli.html#uv_threadpool_sizesize)

### SharedArrayBuffer

A memory buffer that can be shared directly between the main thread and Worker Threads without copying — unlike `postMessage`'s default structured-clone behavior, writes from one thread are visible to others without serialization overhead. `Atomics` provides the read-modify-write operations (`Atomics.add`, `Atomics.wait`, etc.) needed to coordinate access to it safely, since ordinary JS operators aren't atomic across threads.

- [MDN: SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)

---

## Incident Response

### Core dump

A file containing a crashed process's entire memory and register state, analyzed with a native debugger (`lldb`, `gdb`). It's the evidence of last resort for native crashes, and it contains everything the process held in memory, including key material.

### Diagnostic report

A human-readable JSON summary Node writes on demand or on a crash (`--report-on-fatalerror`, `--report-uncaught-exception`, `process.report.writeReport()`) with the JavaScript and native stacks, heap and resource usage, active handles, loaded libraries, and environment variables — so it's sensitive data unless `--report-exclude-env` is set.

- [Node.js docs: diagnostic report](https://nodejs.org/api/report.html)

### NTP (Network Time Protocol)

The protocol systems use to synchronize their clocks against a common time source. Matters for incident response and forensics specifically because reconstructing an accurate cross-system timeline depends on every system's clock actually agreeing with every other's.

---

## Input Validation

### ReDoS (Regular Expression Denial of Service)

An attack exploiting catastrophic backtracking in a regular expression — a crafted input makes the regex engine's matching time explode (exponentially or polynomially), blocking the event loop for seconds or longer on a single request. Constructing a `RegExp` from untrusted input is a stricter variant, since the attacker supplies the pattern itself.

- [OWASP: ReDoS](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS)

---

## Memory

### External memory

Memory held by `Buffer`s, `ArrayBuffer`s, and native addons outside the V8 heap but referenced from it (`process.memoryUsage().external`/`arrayBuffers`). It counts toward RSS and the container limit but not toward V8's heap ceiling, so growth here can cause an OOM kill while the heap looks healthy.

- [Node.js docs: process.memoryUsage()](https://nodejs.org/api/process.html#processmemoryusage)

### Garbage Collection (GC)

V8's automatic process for reclaiming heap memory no longer reachable from a live reference. A GC pass pausing the event loop shows up as latency; a 'memory-reducing' GC pass (which actually returns pooled pages to the OS) is a distinct, less frequent event from an ordinary young-generation collection.

- [V8 docs: trash talk (GC internals)](https://v8.dev/blog/trash-talk)

### Heap

The region of memory V8 manages for JavaScript objects, with its own garbage collector. Bounded by `--max-old-space-size` (old generation) and `--max-semi-space-size` (young generation/nursery) — distinct from RSS, which also includes memory the heap doesn't cover.

- [V8 blog: heap size limits](https://v8.dev/blog/heap-size-limit)

### Heap snapshot

A point-in-time dump of every object on the V8 heap and what retains it, used to find what's keeping memory alive. Capturing one pauses the process and needs roughly twice the heap in free memory, and the file contains every string the heap held — tokens, secrets, personal data — so it's sensitive data.

- [Node.js docs: v8.writeHeapSnapshot()](https://nodejs.org/api/v8.html#v8writeheapsnapshotfilenameoptions)

### RSS (Resident Set Size)

The total memory a process actually occupies in RAM — heap, native Buffers, V8's own overhead, thread stacks, and freed-but-not-yet-returned-to-the-OS pages all count. It's what the OS reports and the largest part of what a container's memory limit counts (the cgroup limit also counts page cache, memory-backed volumes such as tmpfs, and kernel memory charged to the container), and it's routinely larger than `heapUsed` alone.

- [Node.js docs: process.memoryUsage()](https://nodejs.org/api/process.html#processmemoryusage)

### V8

The JavaScript/WebAssembly engine Node.js embeds (also used in Chrome). Owns the heap, garbage collection, JIT compilation, and string storage — several Node-specific gotchas (heap sizing ratios, one-byte vs. two-byte string storage, memory-reducer GC timing) are actually V8 implementation details, not Node's own — though detecting a container's memory limit is Node's and libuv's job; V8 applies its sizing ratio to whatever they report.

- [V8 project site](https://v8.dev/)

---

## Messaging & Queues

### DLQ (Dead Letter Queue)

A separate queue that a message lands in after it's failed processing enough times to exceed a retry limit, so one poison message can't block the rest of the queue and the failure is at least visible instead of silently dropped.

### Saga Pattern

A strategy for multi-step operations spanning more than one service or system: if a later step fails, previously-completed steps are undone via explicit compensating actions, rather than relying on a single distributed transaction (which most systems in this space don't actually support).

### Transactional Outbox Pattern

A pattern solving the 'dual write' problem: instead of writing to a database and separately publishing a message (which can't be done atomically across two systems), the event is written to an outbox table in the same database transaction as the business data, and a separate relay process reliably publishes it from there.

---

## Module Tooling

### ES modules and CommonJS

Node's two module systems: CommonJS (`require`, `module.exports`) and ES modules (`import`/`export`, strict by default, with static imports evaluated before the importing module's body). Recent Node releases can `require()` synchronous ES modules; older ones fail with `ERR_REQUIRE_ESM`.

- [Node.js docs: modules](https://nodejs.org/api/esm.html)

### glibc and musl (C libraries)

The C standard library a Linux binary links against: most distributions ship glibc, Alpine ships musl, and C++ code also needs libstdc++ (whose symbol versions are named `GLIBCXX_`). A binary built against a newer glibc or libstdc++ than the system has won't start, and one built for glibc won't load on musl. Node.js's official Linux binaries set a minimum (glibc 2.28 for Node.js 24), so an older OS that its vendor still supports can run out of Node.js lines that run on it.

- [Node.js BUILDING.md: supported platforms](https://github.com/nodejs/node/blob/main/BUILDING.md#platform-list)

### Monorepo (and Polyrepo)

A monorepo keeps all services/packages in one repository — faster cross-cutting changes and easier shared-tooling enforcement, at the cost of a larger blast radius per change and CI that needs to scale with repo size, not change size. A polyrepo (one repository per service) trades the reverse: strong isolation, but the cross-service-consistency problems (drifted boilerplate, diverging dependency versions) that come from nothing forcing services to stay in sync.

### Native addons and Node-API

Compiled C/C++ modules loaded into Node. Addons built against Node-API keep working across Node majors; addons built against Node's internal ABI must be rebuilt for each major (a `NODE_MODULE_VERSION` mismatch otherwise), and every addon must match the platform and C library of the image it runs in.

- [Node.js docs: Node-API](https://nodejs.org/api/n-api.html)

---

## Networking

### Backpressure

A signal or mechanism that tells an upstream producer to slow down because a downstream consumer can't keep up — without it, a slow dependency causes unbounded queuing and eventual resource exhaustion rather than a controlled, visible degradation.

### Circuit Breaker

A resilience pattern that stops calling a failing downstream dependency after enough consecutive failures ('opens' the circuit), failing fast instead of piling up timeouts, then periodically retries a small amount of traffic to see if the dependency has recovered ('half-open').

### CORS (Cross-Origin Resource Sharing)

A browser security mechanism controlling which origins (domains) may read an API's responses from client-side JavaScript — and which cross-origin requests need a preflight — via response headers like `Access-Control-Allow-Origin`. It isn't access control: a non-browser client ignores it entirely. Should be an exact allowlist of trusted origins; browsers already refuse a wildcard combined with credentials, so the dangerous misconfiguration is reflecting the request's `Origin` header back with credentials allowed.

- [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)

### Keep-Alive

Reusing an existing connection for multiple requests instead of opening a new one each time. Two distinct mechanisms share the name: HTTP-level keep-alive (Node's `server.keepAliveTimeout`, tunable per service) and TCP-level keep-alive (`SO_KEEPALIVE`, which Node doesn't enable by default on raw `net` sockets — the default HTTP agent turns it on for its pooled sockets since Node 19 — and which detects a peer that vanished without a clean close). Mismatched HTTP keep-alive timeouts between Node and an upstream load balancer is a specific, easy-to-miss failure mode covered by `performance-scalability.keepalive-headers-timeout-tuned-to-load-balancer`.

- [Node.js docs: server.keepAliveTimeout](https://nodejs.org/api/http.html#serverkeepalivetimeout)

### RASP (Runtime Application Self-Protection)

Security tooling that instruments an application at runtime to detect and block attacks from inside the process itself, rather than at the network edge like a WAF — able to see application-level context a network filter can't.

### Service Mesh

Infrastructure (Istio, Linkerd, Consul Connect) that handles service-to-service networking concerns — mutual TLS, retries, load balancing, traffic policy — transparently via a sidecar proxy alongside each service, rather than each service implementing them independently in application code.

### SSRF (Server-Side Request Forgery)

An attack where a server is tricked into making an HTTP request to a destination the attacker chose but the server didn't intend — commonly used to reach internal-only services or a cloud provider's metadata endpoint (`169.254.169.254`) from outside. Any feature that fetches a user-supplied URL server-side is a candidate.

- [OWASP: SSRF](https://owasp.org/www-community/attacks/Server_Side_Request_Forgery)

### WAF (Web Application Firewall)

An HTTP-layer (layer 7) filter sitting in front of a web application that inspects and blocks requests matching known attack signatures (SQLi, XSS patterns), as a defense-in-depth layer on top of — never a substitute for — secure application code.

### WebSocket

A protocol providing a persistent, full-duplex connection between client and server over a single TCP connection — unlike HTTP's request/response model, either side can push a message at any time. Horizontally scaling a WebSocket deployment requires a shared pub/sub backplane (any instance can reach any connected client), since a connection is pinned to whichever instance accepted it; sticky routing (a client always reaches the same instance) is an additional requirement for transports that span several HTTP requests, not an alternative.

- [MDN: WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)

---

## Observability: Metrics & Tracing

### N|Solid

NodeSource's Node.js runtime and console, and the publisher of this checklist. The N|Solid Runtime is an open-source build of the Node.js LTS lines with a built-in agent that reports runtime metrics (event loop, GC, heap, HTTP/DNS), traces, and each process's package inventory, and captures CPU profiles and heap snapshots on demand or profiles continuously. The N|Solid Console (SaaS or self-hosted) stores and queries that data, matches each process's packages and Node.js version against security advisories, alerts on fixed metric thresholds, process events, vulnerability findings, and packages' new runtime behavior, and serves all of it to AI agents through an MCP server. Every checklist item is achievable without it.

- [N|Solid documentation](https://docs.nodesource.com/)

### OpenTelemetry

The vendor-neutral standard (APIs, SDKs, and the OTLP wire protocol) for producing traces, metrics, and logs, so instrumentation written once can be sent to any compatible backend.

- [OpenTelemetry](https://opentelemetry.io/)

### SLA (Service Level Agreement)

A contractual commitment to a customer about service performance (uptime, response time), typically with a financial or credit-based penalty for missing it. Distinct from an SLO — an SLA is the external promise; an SLO is the internal target a team sets to make sure it stays comfortably ahead of the SLA.

### SLO (Service Level Objective) & Error Budget

An SLO is an internal target for a measurable signal (99.9% of requests under 200ms, say). The error budget is the allowed amount of failure implied by that target (0.1%, here) — treated as a resource to spend deliberately, with a policy for what happens when it's exhausted (freeze new feature launches, prioritize reliability work), not just a number that's tracked and never acted on.

- [Google SRE book: Embracing Risk (error budgets)](https://sre.google/sre-book/embracing-risk/)

---

## Testing & QA

### DAST (Dynamic Application Security Testing)

Security scanning that probes a running application from the outside — sending it crafted requests (XSS/SQLi payloads, for instance) and observing the responses — rather than analyzing source code directly the way SAST does.

### SAST (Static Application Security Testing)

Security scanning that analyzes source code, without running it, for known vulnerable patterns (injection risks, hardcoded secrets, unsafe deserialization). Catches a different class of issue than DAST, which tests a running application instead.

---

## TLS & Cryptography

### mTLS (Mutual TLS)

TLS where both sides present and verify a certificate, so each party gets cryptographic proof of who's on the other end. Ordinary ('one-way') TLS only proves the server's identity to the client — it does nothing to stop another workload from calling a service and being treated as legitimate.

- [Istio docs: mutual TLS](https://istio.io/latest/docs/concepts/security/#mutual-tls-authentication)
