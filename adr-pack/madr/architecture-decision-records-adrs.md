---
status: proposed
date: 2026-10-08
consulted: [architect]
tags: [documentation]
source: urn:nodesource:checklist-item:documentation-runbooks.architecture-decision-records-adrs
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# How does the team record architectural decisions so each one is findable by id or link?

## Context and Problem Statement

The checklist's rule: Every major architectural choice, including each deliberate choice this checklist flags, resolves to a findable, named ADR.

A decision with no recorded reasoning is a decision the next person has to either blindly preserve out of fear of breaking something they don't understand, or blindly reverse without knowing what tradeoff they're giving up — either way, the actual reasoning that justified the original choice is gone the moment the people who made it leave or forget. ADRs exist for consequential, hard-to-reverse decisions, so the "why" survives past the people who made the call. Several other items in this checklist explicitly call out a choice as deliberate — package manager selection, monorepo vs. polyrepo, relying on Node’s native TypeScript execution, the multi-tenant data isolation model, one-way vs. mutual TLS, which Node.js support tier to run on, how services are instrumented for tracing and use every CPU core, which native addons may enter the dependency tree, ES modules vs. CommonJS — and each one requires being traceable to a *specific*, named ADR, not just covered by a general practice of writing ADRs for "major" decisions. A repo that writes ADRs for some architectural choices but has no findable record for these specific ones has the form of decision-tracking without the substance: a human or an AI agent auditing the codebase later can’t actually answer "why did we choose this" by looking anything up.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* ADRs in each repository
* A shared decision repository
* A wiki or document system

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Search the ADR log for the major architectural choices (database, auth strategy, messaging). Passes if: An ADR exists for each of the three choices.
- List every checklist item framed as a deliberate/documented choice (tagged with the `decision-record` topic) and look up the corresponding ADR. Passes if: Every such item resolves to a findable, named ADR.

## Pros and Cons of the Options

### ADRs in each repository

Decision records live next to the code they govern (for example MADR files in `docs/decisions`). A decision that spans several repositories has no single home.

* Good, because a decision and the code it governs land in the same pull request and review
* Good, because plain files in `docs/decisions` work with standard ADR tools and need no extra access
* Bad, because a decision spanning several repositories has no single home, so it is duplicated or missing
* Bad, because seeing every decision across the organization means visiting every repository

### A shared decision repository

One repository of decision records that every code repository points to: a decision spanning repositories is recorded once, but a decision and its implementation land in different pull requests.

* Good, because a decision spanning repositories is recorded once, with one numbering and one review process
* Good, because every code repository can point to the same decisions
* Bad, because a decision and its implementation land in different pull requests, so they can drift apart
* Bad, because each code repository needs configuration or tooling to find the decisions that govern it

### A wiki or document system

Easy for anyone to edit; whether each decision is findable by id or link, and whether its history is kept, depends on the tool and on discipline.

* Good, because anyone can write and comment, including people outside engineering
* Bad, because there is no review gate by default, and stable ids, status and history depend on the tool and on discipline
* Bad, because agents and CI can read the decisions only through that tool's API

## Keeping it true

**Scheduled Check** — periodic review correlating large architecture-related PRs against ADR additions, flagging decisions made without one.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `documentation-runbooks.architecture-decision-records-adrs` in section 18, Documentation & Runbooks. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
