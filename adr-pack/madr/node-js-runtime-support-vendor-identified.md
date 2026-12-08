---
status: proposed
date: 2026-10-08
consulted: [sre-oncall, architect]
tags: [vendor-management, deployment-release]
source: urn:nodesource:checklist-item:vendor-support-escalation-matrix.node-js-runtime-support-vendor-identified
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# What support backs the Node.js runtime in production, and how is it reached?

## Context and Problem Statement

The checklist's rule: The Node.js runtime support vendor, contract ID, contact channel, and SLA are documented alongside a dated record of why that choice was made.

Document whether the runtime is on community LTS support only, or backed by a paid commercial support contract (from a commercial Node.js support vendor) — including the exact contact channel (support portal URL, email, phone, dedicated Slack Connect channel), account/contract ID, and guaranteed SLA response time. "We're on our own once this version hits EOL" should be a known, deliberate decision, not something discovered mid-incident.

## Decision Drivers

* Priority in the production-readiness checklist: critical

## Considered Options

* Community LTS only
* A commercial Node.js support contract

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Inspect the incident-response runbook for the Node.js runtime support entry. Passes if: The runtime support vendor (or an explicit community-LTS-only statement), contract ID, contact channel, and SLA response time are documented and linked from the incident-response runbook.
- Locate the record of the runtime support decision itself. Passes if: An ADR entry, or a clearly dated section of the runbook, names the decision and its rationale. Current vendor contact information with no record of when or why that vendor was chosen fails.

## Pros and Cons of the Options

### Community LTS only

No paid contract. The team relies on the community LTS releases, and has decided deliberately what happens once a version reaches end of life, rather than discovering it mid-incident.

* Good, because no cost, and LTS lines receive security fixes on a published schedule
* Bad, because there is no guaranteed response time: help during an incident comes through public channels
* Bad, because after end of life there are no fixes at all, so upgrades have to be planned against the published dates

### A commercial Node.js support contract

A paid contract from a commercial Node.js support vendor, documented with its contact channel (support portal, email, phone or shared chat channel), account or contract ID, and guaranteed SLA response time, and linked from the incident-response runbook.

* Good, because a guaranteed response time and a named escalation path when the runtime itself is the problem
* Good, because some contracts include security fixes for release lines past end of life, which buys time for an upgrade
* Bad, because it costs money, and the contract, contact channel and ID have to be kept current in the runbook
* Bad, because it does not remove the need to upgrade

## Keeping it true

**Scheduled Check** — periodic verification that the support contract is still active (not lapsed at renewal) and that the named contact/channel still works.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `vendor-support-escalation-matrix.node-js-runtime-support-vendor-identified` in section 15, Vendor Support & Escalation Matrix. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
