---
status: proposed
date: 2026-10-08
consulted: [architect, qa-test]
tags: [business-metrics]
source: urn:nodesource:checklist-item:architecture-codebase.money-arithmetic-uses-integer-minor-units-or-decimal-library
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# How are financial amounts represented, and which rounding mode applies?

## Context and Problem Statement

Applies when the service computes, stores, or displays financial amounts.

The checklist's rule: Financial amounts use integer minor units or a decimal library, never floating-point `Number` arithmetic.

JavaScript's `Number` type is IEEE 754 double-precision floating point, which cannot exactly represent most decimal fractions — `0.1 + 0.2` evaluates to `0.30000000000000004`, not `0.3`, and the error compounds every time a value derived this way is added, multiplied, or persisted again. A single off-by-a-fraction-of-a-cent discrepancy on one transaction looks like noise; the same bug running across every transaction for months is a books-don't-reconcile problem finance discovers at close, a customer-facing total that's visibly wrong by a cent on a receipt, or — worse — a rounding direction that consistently favors the house, which reads as fraud even when it's an honest bug. Money is represented as an integer count of the currency's minor unit (cents, not dollars) or via an arbitrary-precision decimal library (`decimal.js`, `dinero.js`, `currency.js`), never `Number` arithmetic on a fractional/dollar amount. This item is about how a financial amount is *computed and represented* once the server already has it; whether the server trusts a client-submitted amount at all is `security-posture.server-side-financial-amount-computation`'s separate concern. Which representation and rounding mode (round-half-up, banker's rounding, or a specific library's default) a codebase uses is a decision that belongs in a specific, citable ADR, not an unrecorded default — a later engineer switching libraries or "fixing" a rounding call site without revisiting that record is exactly how a codebase ends up with two incompatible money representations quietly disagreeing with each other by a cent.

## Decision Drivers

* Priority in the production-readiness checklist: important
* Compliance: SOC 2 (Processing Integrity trust category)

## Considered Options

* Integer minor units
* One arbitrary-precision decimal library

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Grep for arithmetic operators (`+`, `-`, `*`, `/`) applied directly to a currency field/variable stored as a JS `Number` with a fractional/dollar value. Passes if: Zero hits. Each hit is a candidate bug.
- Survey every code path that computes, stores, or displays a financial amount. Passes if: A single representation (integer minor units, or one specific named decimal library) is used everywhere, with no mix of raw floats and a decimal library across services.
- Run the actual money-arithmetic path against an IEEE-754-adversarial input pair (values that sum to `0.30000000000000004` in raw floating point). Passes if: The result is exact.
- Look for the decision record and compare it against the code. Passes if: A specific, named ADR documents the chosen representation and rounding mode, and the code enforces what it states.

## Pros and Cons of the Options

### Integer minor units

Amounts are an integer count of the currency's minor unit (cents, not dollars) everywhere. The rounding mode (for example round-half-up or banker's rounding) is recorded, and applied wherever a fraction of a minor unit arises.

* Good, because integer arithmetic is exact and needs no dependency
* Good, because amounts store in integer database columns and survive JSON without precision loss
* Bad, because currencies have different minor units (0 decimal places for JPY, 3 for KWD), so the exponent has to travel with each amount
* Bad, because rates, tax and currency conversion produce fractions of a minor unit, so every such step needs an explicit rounding call
* Bad, because amounts above `Number.MAX_SAFE_INTEGER` minor units need `BigInt`

### One arbitrary-precision decimal library

A single named library (such as `decimal.js`, `dinero.js` or `currency.js`) represents every amount, never mixed with raw floats across services. The rounding mode, or the library's default, is recorded.

* Good, because rates, tax and currency conversion keep their full precision until the one point where they are rounded
* Good, because rounding modes are built into the library, so the recorded mode is applied the same way everywhere
* Bad, because every money path depends on the library, and its values must cross JSON, the database and service boundaries as strings or a decimal column type, never as a `Number`
* Bad, because decimal arithmetic is slower than integer arithmetic on hot paths
* Bad, because a second library or a raw float creeping in reintroduces the bug, so the choice needs enforcing in review or lint

## Keeping it true

**CI Gate** — money values use a branded/nominal type (or a `Money`/decimal-library wrapper class with no public arithmetic on raw `number`) so that accidental floating-point arithmetic on a financial amount is a type error, caught by the same `tsc --noEmit` gate as the rest of the codebase's type safety — not a runtime bug discovered later. **Scheduled Check** — a periodic reconciliation job sums individual transaction amounts and compares the total against an independent ledger/accounting total (or a fixed-point recomputation of the same period), flagging any drift beyond a defined tolerance, since a systemic rounding bug shows up here even if it slipped past code review and every individual transaction looks fine in isolation; the same cadence also confirms the ADR for the chosen representation/rounding mode still has a findable, named entry and still matches what's actually enforced in code.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.money-arithmetic-uses-integer-minor-units-or-decimal-library` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
