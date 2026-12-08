---
status: proposed
date: 2026-10-08
consulted: [architect, sre-oncall]
tags: [cpu-performance, deployment-release]
source: urn:nodesource:checklist-item:performance-scalability.multi-core-utilization
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# How does each service use every allocated CPU core: more single-process replicas, or several worker processes inside each container?

## Context and Problem Statement

The checklist's rule: Request handling runs across every allocated CPU core rather than in one Node process on a single core.

Node runs JavaScript on a single thread — GC, the compiler, and the libuv threadpool do use other cores, but one process's request-handling JavaScript can only ever use one core, so running exactly one Node process on a multi-core machine leaves the other cores completely idle while that single process becomes the bottleneck under real load, long before the machine's actual capacity is exhausted. Use PM2 in cluster mode, Node's `cluster` module, or (preferred at scale) multiple container replicas orchestrated by Kubernetes/ECS; `worker_threads` suit offloading CPU-heavy work, not scaling request handling (Node's own docs note they don't help much with I/O-bound work). In `cluster` mode (or a process manager's cluster mode, e.g. PM2), the primary has to coordinate shutdown explicitly: on `SIGTERM` it should disconnect every worker so each drains its in-flight requests within the grace period (see `architecture-codebase.graceful-shutdown`) — and if the primary itself dies, its workers exit with it, dropping every in-flight request across all of them at once. Size the worker count to the CPU actually allocated to the container rather than the host — `os.cpus()` reports the host's cores — and prefer `os.availableParallelism()` over `os.cpus().length`. Which of the two a service uses (more single-process replicas, or several worker processes inside each container) belongs in a specific, citable ADR (or equivalent decision record), because memory sizing, health checks and shutdown work differently in each: with workers inside a container, each worker's heap limit (`--max-old-space-size`) has to fit its share of the container's memory limit, or one worker's growth gets the whole container killed.

## Decision Drivers

* Priority in the production-readiness checklist: critical

## Considered Options

* Single-process replicas
* Worker processes inside each container

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Apply load high enough that a single process would reach at least 80% of one core, using a single-process baseline run to find that level. Passes if: The load test runs at or above that level (or a documented, reviewed alternative load level).
- Observe per-core and per-process CPU usage across the allocated cores during the load. Passes if: CPU is spread across the allocated cores; no single process is pinned near 100% while other cores idle.
- Inspect the deployment configuration against the recorded choice. Passes if: With replicas, each container runs one process and the replicas cover the allocated CPU; with workers, the worker count comes from `os.availableParallelism()` and each worker's `--max-old-space-size` fits its share of the container's memory limit.
- Look for the decision record for how the service uses every CPU core. Passes if: A specific, named ADR or decision record documents the choice and is findable by id or link.

## Pros and Cons of the Options

### Single-process replicas

Each container runs one Node.js process, and the orchestrator runs enough replicas to use the CPU the service is allocated.

* Good, because the orchestrator already restarts, health-checks and scales each process, so there's no in-container supervisor to get wrong
* Good, because each process has the container's whole memory limit, so heap sizing is one number per container
* Bad, because what every process holds (the runtime, connection pools, in-memory caches) is paid once per replica, so memory use and database connections grow with the replica count
* Bad, because in-memory caches aren't shared between replicas

### Worker processes inside each container

A primary process (Node's `cluster` module, or a process manager's cluster mode) forks one worker per allocated core and coordinates their shutdown.

* Good, because fewer, larger containers to schedule, with the workers sharing one listening port through the primary
* Good, because a crashed worker is replaced in-process by the primary, without the orchestrator scheduling a new container
* Bad, because the container's memory limit is shared: each worker's `--max-old-space-size` has to fit its share, or one worker's growth gets the whole container killed
* Bad, because if the primary dies, every worker exits with it, dropping all their in-flight requests at once
* Bad, because health checks reach whichever worker accepts the connection, so one hung worker can go unnoticed while the others answer

## Keeping it true

**Runtime Metric + Alert** — per-core CPU utilization and replica-count metrics, alerting on imbalance or on replica count dropping below the configured minimum. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry recording which approach was chosen and why, not just that ADRs exist as a general practice.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `performance-scalability.multi-core-utilization` in section 6, Performance & Scalability. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
