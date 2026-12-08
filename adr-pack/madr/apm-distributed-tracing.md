---
status: proposed
date: 2026-10-08
consulted: [sre-oncall, architect]
tags: [observability-metrics-tracing]
source: urn:nodesource:checklist-item:observability-monitoring-logging-alerting.apm-distributed-tracing
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# How are services instrumented for tracing: with the OpenTelemetry SDK, a tracing vendor's own agent, or tracing built into the Node.js runtime?

## Context and Problem Statement

The checklist's rule: Distributed traces let an engineer drill from a slow endpoint to the specific slow span and pivot to the same request's logs and metrics.

When a request spans multiple services, each service's own logs and metrics only show that its own piece ran fast — with nothing connecting the dots across services, the actual bottleneck (a slow downstream call, an N+1 query three hops away) is invisible unless someone manually stitches together timestamps from every service involved by hand. Traces request latency end-to-end, identifies slow DB queries/N+1 patterns, ties traces back to logs and metrics. In Node, instrumentation libraries work by patching modules as they load, so they have to be registered before the application's own modules: a preload such as `--require` for CommonJS, or `--import` with a loader hook for ES modules, which OpenTelemetry's Node instrumentation still marks experimental. A service that skips the preload, or bundles the modules it should patch, runs with no spans and no error while the tracing pipeline as a whole looks alive. Which approach the services use (the vendor-neutral OpenTelemetry SDK, a tracing vendor's own agent, or tracing built into the Node.js runtime distribution) is hard to reverse once spans, context propagation and custom attributes are wired through every service, so it belongs in a specific, citable ADR (or equivalent decision record), not an accident of which service was instrumented first.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* The OpenTelemetry SDK
* A tracing vendor's agent
* Tracing built into the Node.js runtime

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Pick a slow endpoint from a dashboard and open its trace. Passes if: You can drill from the trace into the specific slow span, down to an identifiable slow DB query or N+1 pattern, not a generic service-level span.
- From that same trace, follow links to the logs and metrics for the same request. Passes if: A working trace-to-log and trace-to-metric link exists, for example via a shared trace ID.
- Inspect each service's start command (or `NODE_OPTIONS`) for its instrumentation setup. Passes if: Instrumentation is registered before the application's own modules load, through a `--require` or `--import` preload, and the modules it patches aren't bundled.
- Query the trace backend for recent spans from each service. Passes if: Every service has produced spans recently; none has dropped out of traces while the pipeline as a whole still reports.
- Look for the decision record for the instrumentation approach. Passes if: A specific, named ADR or decision record documents the choice and is findable by id or link.

## Pros and Cons of the Options

### The OpenTelemetry SDK

The vendor-neutral OpenTelemetry API, SDK and instrumentation libraries, exporting over OTLP to whichever backend the team runs, often through a collector.

* Good, because the backend can change by reconfiguring the exporter or collector, without touching instrumentation code
* Good, because one API and one context-propagation format across services and languages
* Bad, because it's assembled from parts (SDK, instrumentation libraries, exporter, often a collector), and instrumentation libraries vary in maturity
* Bad, because instrumentation has to be registered before the modules it patches load, and ES modules need a loader hook that OpenTelemetry marks experimental

### A tracing vendor's agent

The vendor's own Node.js agent, loaded at startup, instrumenting libraries automatically and reporting to that vendor's backend.

* Good, because the least setup: one package loaded at startup, with automatic instrumentation and a matching backend
* Good, because the vendor maintains instrumentation for the libraries it covers
* Bad, because custom spans and attributes written against the vendor's API tie the code to that vendor, so switching means re-instrumenting
* Bad, because the agent has to support a new Node.js major before services can upgrade to it

### Tracing built into the Node.js runtime

A Node.js runtime distribution that records spans itself, with no instrumentation package to preload, and exports them to a tracing backend.

* Good, because no preload or module ordering to get wrong: spans come from the runtime itself
* Good, because nothing to add to application code for the operations the runtime covers
* Bad, because it covers only the operations the runtime instruments itself, so database and queue spans still need instrumentation libraries
* Bad, because tracing is tied to running that runtime distribution in every service

## Keeping it true

**Runtime Metric + Alert** — alert if trace volume drops to near-zero unexpectedly, overall or for any one service; a broken tracing pipeline is worse than none, because dashboards look "healthy" with no data, and a service that lost its instrumentation preload drops out silently while the others keep reporting. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry recording which instrumentation approach was chosen and why, not just that ADRs exist as a general practice.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `observability-monitoring-logging-alerting.apm-distributed-tracing` in section 10, Observability: Monitoring, Logging & Alerting. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
