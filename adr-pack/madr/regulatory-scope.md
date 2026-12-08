---
status: proposed
date: 2026-10-08
consulted: [compliance-auditor, privacy-dpo, security-infosec, product-manager]
tags: [compliance-governance, data-privacy]
source: urn:nodesource:profile:regulatory-scope
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Which laws and compliance frameworks apply to this service, and what fact decides each one?

## Context and Problem Statement

Many items in the production-readiness checklist are tagged with a law or binding requirement (GDPR, PCI DSS, the EU Cyber Resilience Act) or a voluntary framework (SOC 2, ISO 27001). A tag says which regime an item helps with, not whether that regime reaches this service: GDPR applies only when personal data of people in the EU is processed, PCI DSS only when card data is handled, and so on. Without a record of which regimes apply, a review either treats every tag as an obligation, and reports a GDPR gap for a service that holds no EU personal data, or quietly ignores tags nobody has checked. Record each regime as in scope, out of scope, or not yet determined, with the fact about this service that decides it, so the call is re-checked when that fact changes: a first EU customer, a first card payment, a first federal contract. Whether a law applies is a judgment for counsel; this record is where the outcome, and the fact it rests on, live.

## Considered Options

* In scope (`yes`)
* Out of scope (`no`)
* Not yet determined (`undetermined`)

## Decision Outcome

<!-- Summarize the tables below in a sentence or two: what is in scope, and what was ruled out. -->

### Confirmation

- Every row in both tables has **In scope** set to `yes`, `no` or `undetermined`.
- Every `no` names the fact about this service that rules the regime out, and every `undetermined` names an owner and a date to decide by.
- The record names a review date, and its facts are re-checked whenever the service gains a new market, customer type, payment flow or category of data.

## Pros and Cons of the Options

### In scope (`yes`)

The regime applies to this service, and the checklist items tagged with it are obligations here.

### Out of scope (`no`)

The regime doesn't reach this service, because of the fact the row names; when that fact changes, so does the answer.

### Not yet determined (`undetermined`)

Someone owns finding out, and the row says who and by when.

## Regulatory drivers

Laws and binding requirements. PCI DSS is contractual, imposed by the card networks rather than by statute, but is mandatory once a service is in scope. Set **In scope** to `yes`, `no` or `undetermined` on each row, and give the fact about this service that decides it.

| Name | Applies when | In scope | Why, for this service |
|---|---|---|---|
| GDPR (EU) | the service processes personal data in the context of an establishment in the EU, or offers goods or services to people in the EU or monitors their behavior there, wherever the company is based (Art. 3) | undetermined |  |
| HIPAA (US) | the organization is a covered entity (a health plan, a health care clearinghouse, or a provider that transmits health information electronically in standard transactions) or a business associate handling protected health information for one; business associates are directly liable under the Security Rule | undetermined |  |
| PCI-DSS | the service stores, processes or transmits cardholder data, or can affect the security of systems that do; serving every card field from the payment provider keeps the application's own servers out of most of it | undetermined |  |
| CCPA/CPRA (California) | the business is a for-profit doing business in California that meets one threshold: annual gross revenue over the inflation-adjusted limit (US$26,625,000 from January 2025), buying, selling or sharing the personal information of 100,000 or more California residents or households, or earning half or more of its revenue from selling or sharing it | undetermined |  |
| ADA Title III (US accessibility) | the business is a public accommodation in the US (open to the public, such as retail, banking, hospitality or health care); the Department of Justice applies Title III to its websites and apps but sets no technical standard, and WCAG is the usual reference | undetermined |  |
| European Accessibility Act (EU) | the service is one the Act covers (among others e-commerce, consumer banking, e-books, electronic communications, access to audiovisual media, and passenger transport websites and ticketing) offered to consumers in the EU; it applies from 28 June 2025, and microenterprises providing services are exempt | undetermined |  |
| Executive Order 14028 / NIST SSDF (US federal software supply chain) | the software is sold to US federal agencies; since OMB memorandum M-26-05 (January 2026) rescinded the government-wide secure software development attestation, each agency sets its own requirements, often in the contract | undetermined |  |
| Cyber Resilience Act (EU) | the service is a product with digital elements, or the remote data processing of one, made available on the EU market; pure SaaS that isn't the remote data processing of such a product is generally outside it. Reporting of actively exploited vulnerabilities and severe incidents applies from 11 September 2026, most other obligations from 11 December 2027 | undetermined |  |

## Voluntary frameworks

Attestations, certifications and standards: in scope when the business commits to them, usually because customers or contracts ask. Set **In scope** to `yes`, `no` or `undetermined` on each row, and give the fact about this service that decides it.

| Name | Applies when | In scope | Why, for this service |
|---|---|---|---|
| SOC 2 | customers or contracts ask for a SOC 2 report; a Type II report attests controls operated throughout a period, so their evidence has to be retained | undetermined |  |
| ISO 27001 | the organization holds or is pursuing ISO/IEC 27001 certification for an information security management system that covers this service | undetermined |  |
| OWASP ASVS | the team verifies the application against an OWASP Application Security Verification Standard level, often because a customer, contract or penetration-test scope names one | undetermined |  |
| CIS Benchmarks | the team hardens hosts, containers or clusters to a CIS Benchmark, often because an auditor or customer asks for a named one | undetermined |  |
| WCAG | the team targets a WCAG conformance level for user-facing surfaces; 2.1 or 2.2 AA is the usual target, and the one most accessibility laws point to | undetermined |  |
| EN 301 549 | the service is sold to or run for EU public-sector bodies, whose accessibility requirements (the Web Accessibility Directive, and public procurement) are based on EN 301 549 | undetermined |  |

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): profile `regulatory-scope` (Regulatory and compliance scope), which decides how the checklist's tags apply to this service. Import it as a proposal with `adrctl import`, set every row, and record the decision. It is not legal advice.
