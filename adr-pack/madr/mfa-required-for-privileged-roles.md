---
status: proposed
date: 2026-10-08
consulted: [security-infosec, compliance-auditor]
tags: [auth-authorization]
source: urn:nodesource:checklist-item:authentication-authorization.mfa-required-for-privileged-roles
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Which roles and account types must use phishing-resistant MFA?

## Context and Problem Statement

Applies when the service has interactive user accounts with privileged or administrative roles.

The checklist's rule: Privileged roles require phishing-resistant MFA, with enrollment enforced before any privileged capability can be used.

A privileged role is exactly the account an attacker most wants to reach, and a leaked or phished password alone is often all it takes to get there if nothing else stands in the way — MFA is the control that still holds after the password itself is compromised — provided it's phishing-resistant: adversary-in-the-middle phishing kits relay SMS codes, TOTP codes, and push approvals in real time, so privileged roles should use WebAuthn/passkeys or hardware security keys rather than a code a user can be tricked into typing into the wrong page. MFA doesn’t need to be required for every user on day one to be worth having — but for any role with access to refunds, financial data, user bans, or configuration changes, it should be non-optional, and enrollment should be enforced the first time an account is granted such a role (not offered as a skippable setting the user might never revisit). A privileged role with an unenrolled account should be blocked from using that role’s capabilities until MFA enrollment completes. Exactly which roles and account types fall under "non-optional" — every account, or only a named subset (admin, finance, support-with-refund-access) — is itself a decision that belongs in a specific, citable ADR, not an assumption baked silently into whichever roles happen to be hardcoded in the enrollment-enforcement check today; a role added later without revisiting that record is exactly how a genuinely privileged role ends up quietly outside MFA's scope. Credentials with no interactive login (an admin API token, a CLI service credential) cannot carry MFA; their scoping and revocation are covered by `authentication-authorization.scoped-hashed-revocable-api-keys` instead.

## Decision Drivers

* Priority in the production-readiness checklist: critical
* Regulatory driver: PCI-DSS
* OWASP Top 10: A07:2025-Authentication Failures
* Compliance: SOC 2 CC6.1
* Compliance: PCI-DSS 8.4.1
* Compliance: PCI-DSS 8.4.2

## Considered Options

* Every interactive account
* A named set of privileged roles

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Grant a privileged role to a test account with no MFA enrolled, then attempt a privileged capability. Passes if: The account is required to enroll before it can exercise any privileged capability, not merely encouraged to.
- Inspect the factors accepted for privileged roles. Passes if: Only phishing-resistant factors (WebAuthn/passkeys or hardware keys) are accepted, not SMS or TOTP alone.
- Locate the specific, named ADR (or equivalent recorded decision) that enumerates which roles/account types require MFA. Passes if: Such a record exists and names the roles explicitly.
- Compare the role list enforced by the enrollment-enforcement code against the ADR's list. Passes if: The lists match exactly, with no superset or subset.

## Pros and Cons of the Options

### Every interactive account

Every account must enroll in MFA, and privileged roles accept only phishing-resistant factors (WebAuthn/passkeys or hardware security keys), not SMS or TOTP alone.

* Good, because there is no gap when an account is granted a privileged role later, because it is already enrolled
* Good, because ordinary accounts, and the user data they reach, are also protected from password-only takeover
* Bad, because every user faces enrollment, and support handles lost devices and recovery for all of them
* Bad, because account recovery becomes the weakest path, so it needs the same scrutiny as sign-in

### A named set of privileged roles

Only the roles the record names (for example admin, finance, support with refund access) require phishing-resistant MFA, with enrollment enforced when the role is granted. The enforcement check must list exactly those roles, so a role added later is reviewed against the record.

* Good, because enrollment friction and support cost fall only where the risk is concentrated
* Good, because the record and the enforcement check list the same roles, so the scope is explicit
* Bad, because a role added later is outside the scope until someone revisits the record
* Bad, because ordinary accounts stay open to password-only takeover, which matters if they can escalate or reach sensitive data

## Keeping it true

**Runtime Metric + Alert** — track the count of privileged-role accounts without completed MFA enrollment; this should be zero in steady state, so any non-zero reading is an alertable gap, not a dashboard curiosity. **Scheduled Check** — a periodic query confirms the ADR defining MFA-required roles still has a findable, named entry, and diffs the actual enforced role list against what the ADR specifies — flagging drift in either direction, a role added to the enforcement check without updating the record, or a role named in the ADR the enforcement check no longer actually covers.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `authentication-authorization.mfa-required-for-privileged-roles` in section 2, Authentication & Authorization. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
