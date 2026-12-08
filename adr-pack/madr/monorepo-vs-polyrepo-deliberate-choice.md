---
status: proposed
date: 2026-10-08
consulted: [architect]
tags: [module-tooling, documentation]
source: urn:nodesource:checklist-item:architecture-codebase.monorepo-vs-polyrepo-deliberate-choice
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Do the services and packages live in one repository, or in one repository each?

## Context and Problem Statement

Applies when the codebase spans more than one service or package.

The checklist's rule: The monorepo-versus-polyrepo choice is recorded in a specific, findable ADR naming the tradeoffs accepted.

A monorepo (all services/packages in one repository) trades faster cross-cutting changes, atomic commits across package boundaries, and easier shared-tooling enforcement for a larger blast radius per change, slower CI without the right tooling, and a repository that keeps growing regardless of team boundaries. A polyrepo (one repository per service) trades the reverse: strong isolation and independent release cadence for the exact cross-service-consistency problems this checklist repeatedly calls out (shared boilerplate drifting, dependency versions diverging, edge-layer config reimplemented per service). Neither is universally correct — the choice (and a plan for the failure modes it doesn’t solve) should be a documented decision, not an accident of how the codebase happened to grow.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* Monorepo
* Polyrepo

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Look for an ADR (per `documentation-runbooks.architecture-decision-records-adrs`) covering the monorepo-vs-polyrepo choice. Passes if: An ADR documents the choice as a deliberate decision and names the specific tradeoffs accepted.
- Ask for that specific ADR by name or link. Passes if: The specific ADR can be named or linked. Pointing to a general ADR process does not pass.

## Pros and Cons of the Options

### Monorepo

All services and packages in one repository: faster cross-cutting changes, atomic commits across package boundaries and easier shared-tooling enforcement, for a larger blast radius per change, slower CI without the right tooling, and a repository that keeps growing regardless of team boundaries.

* Good, because a change across several packages lands in one atomic commit and one review
* Good, because one set of tooling, lint rules and CI configuration applies everywhere, and one lockfile keeps dependency versions consistent
* Bad, because CI has to build and test only what a change affects, or it slows down as the repository grows
* Bad, because permissions are repository-wide, so ownership has to come from path-based rules such as code owners
* Bad, because a broken main branch blocks every team at once

### Polyrepo

One repository per service: strong isolation and an independent release cadence, at the cost of cross-service consistency (shared boilerplate drifting, dependency versions diverging, edge-layer configuration reimplemented per service).

* Good, because each service's CI, permissions and release cadence are independent of every other service
* Good, because a change can only break the service it is in
* Bad, because a change across services needs coordinated pull requests and releases
* Bad, because shared boilerplate and dependency versions drift apart unless automation keeps them aligned
* Bad, because shared code has to be published as versioned libraries before services can use it

## Keeping it true

**Scheduled Check** — a periodic review re-evaluates whether the original tradeoffs still hold as the codebase and team have grown, since the right choice at 3 services and 5 engineers is not necessarily the right one at 30 and 50.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.monorepo-vs-polyrepo-deliberate-choice` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
