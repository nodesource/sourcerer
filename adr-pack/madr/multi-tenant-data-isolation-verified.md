---
status: proposed
date: 2026-10-08
consulted: [security-infosec, compliance-auditor, privacy-dpo, architect]
tags: [data-privacy, auth-authorization, documentation, database]
source: urn:nodesource:checklist-item:security-posture.multi-tenant-data-isolation-verified
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Which tenant isolation model does the service use, and what enforces it on every query?

## Context and Problem Statement

Applies when the service is multi-tenant.

The checklist's rule: No tenant can read or write another tenant's data, as proven by active cross-tenant access tests.

Shared-schema (a `tenant_id` column filtering every query), schema-per-tenant, and database-per-tenant each trade isolation strength against operational cost and complexity differently, and the choice should be explicit rather than defaulted into. Whichever model is chosen, the failure mode that matters most is the same: a query that's supposed to be scoped to one tenant but isn't — a forgotten `WHERE tenant_id = ?`, an ORM default scope that doesn't apply to a raw query, a cache key missing the tenant dimension — silently returning or writing another tenant's data. This is a more severe failure than most security bugs this checklist covers, since it's a direct breach of the specific promise a multi-tenant product makes to every customer simultaneously, and it's easy for it to go undetected in normal testing since everything still 'looks like it's working' from the perspective of whichever tenant's test account happened to be used. That choice belongs in a specific, citable ADR too — the isolation model is exactly the kind of decision `documentation-runbooks.architecture-decision-records-adrs` requires be traceable to a named record, not just "the team discussed it once." A test suite that tries the specific cross-tenant attack catches a bug only if that suite's coverage happens to include the code path where it was introduced — a genuinely blanket, structural mechanism is the stronger defense, since it doesn't depend on a human remembering to write a new test for a new query. For shared-schema Postgres specifically, Row-Level Security (RLS) policies (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, a `CREATE POLICY` scoping every row to the session's tenant context) enforce isolation at the database itself, independent of whether the application code remembers a `WHERE tenant_id = ?` clause — even a raw, hand-written query that forgot the filter is still scoped correctly, since the database, not the application, is what's enforcing it — with two traps that silently disable it. RLS doesn't apply to the table's owner unless the table also has `FORCE ROW LEVEL SECURITY`, and never applies to superuser or `BYPASSRLS` roles, so an application that connects as the migration/owner role gets no protection at all while `relrowsecurity` still reads true. And the tenant context has to be scoped to a transaction (`SET LOCAL`, or `set_config(..., true)`): a plain `SET` on a pooled connection carries the previous request's tenant into the next request that borrows that connection. Where RLS isn't available (a database that doesn't support it, or a schema/database-per-tenant model instead), the equivalent blanket-coverage pattern is centralizing all data access through one data-access layer that reads the current tenant from request-scoped context (Node's `AsyncLocalStorage`, set once at the top of the request) and applies it automatically — this doesn't eliminate the risk of a bypass entirely (a raw query issued outside that layer still isn't protected), but it narrows where a mistake can even be made to one reviewable chokepoint instead of every individual query site in the codebase. Isolation also depends on where each request's tenant comes from. If any ingress (an API, an ingest or telemetry endpoint, a message consumer) takes the tenant from a value the sender controls, such as the `Host` header, a subdomain, a path segment, or a body field, without checking it against an authenticated credential, then every query can be scoped perfectly and still serve or store the wrong tenant's data, because the attacker chose the scope. Stores without row-level security (an analytics database, object storage, a search index, a cache) need the same blanket coverage from somewhere else: the centralized data-access layer, a per-tenant credential or key prefix, or the store's own row policy where it has one.

## Decision Drivers

* Priority in the production-readiness checklist: critical
* OWASP Top 10: A01:2025-Broken Access Control
* Compliance: SOC 2 CC6.1
* Compliance: ISO 27001 A.8.3 (information access restriction)

## Considered Options

* Shared schema with a `tenant_id` column
* Schema per tenant
* Database per tenant

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- For a sample of data-access code paths, inspect every query that reads or writes tenant-scoped data. Passes if: Every query is explicitly filtered by tenant identity, not reliant on an ORM default that a raw query or new code path could bypass.
- Run a test that attempts to access one tenant's data using another tenant's authenticated session. Passes if: The access is rejected.
- At every ingress (HTTP APIs, ingest or telemetry endpoints, message consumers, scheduled jobs), trace how the tenant for each request or message is determined. Passes if: It comes from an authenticated credential or server-side state. A client-controlled value such as the `Host` header, a subdomain, or a body field only selects a tenant the credential is then checked against.
- Locate the documentation of the isolation-model choice. Passes if: A specific, named ADR or decision record documents the choice.
- Where Postgres holds tenant-scoped data, check for RLS on every tenant-scoped table: policies enabled and forced (`relforcerowsecurity`), the app's role neither table owner nor `BYPASSRLS`, and tenant context set with `SET LOCAL` in each transaction. Passes if: All these conditions hold, or a single centralized data-access layer is required for every query.
- If neither structural mechanism from the RLS check exists, read the ADR. Passes if: The ADR explicitly states that verification rests entirely on the cross-tenant test suite's coverage completeness.
- For every tenant-scoped store without RLS (an analytics database, object storage, a search index, a cache), inspect how reads and writes are scoped. Passes if: Every access goes through the centralized data-access layer, a per-tenant credential or key prefix, or the store's own row policy.

## Pros and Cons of the Options

### Shared schema with a `tenant_id` column

The least isolation and least operational cost of the three: every query must be scoped. On Postgres, Row-Level Security policies enforce the scope in the database itself (with `FORCE ROW LEVEL SECURITY`, an application role that is neither the owner nor `BYPASSRLS`, and transaction-scoped tenant context); elsewhere, one centralized data-access layer applies the tenant from request-scoped context.

* Good, because the lowest cost: one schema, one migration, one connection pool, and many small tenants are cheap
* Good, because Row-Level Security can enforce the scope in the database itself, independent of application code
* Bad, because one unscoped query, raw SQL or cache key leaks data across every tenant at once
* Bad, because one tenant's heavy load affects every other tenant
* Bad, because exporting, restoring or deleting one tenant is a filtered operation across shared tables

### Schema per tenant

Each tenant's data in its own schema: stronger isolation than a shared schema, at more operational cost and complexity. The tenant's schema is selected in one centralized place, from an authenticated credential.

* Good, because a query cannot reach another tenant's tables without naming its schema
* Good, because one tenant can be exported, restored or dropped on its own
* Bad, because every migration runs once per schema, and thousands of schemas strain the database catalog
* Bad, because pooled connections must set the tenant schema on every checkout, or a stale setting serves the wrong tenant

### Database per tenant

The strongest isolation of the three, at the most operational cost and complexity. The database is selected from an authenticated credential, never from a value the sender controls.

* Good, because the strongest isolation: a tenant can have its own region, encryption keys, backups and capacity
* Good, because one tenant's load or outage stays with that tenant
* Bad, because cost and operational work grow with every tenant, including migrations across every database
* Bad, because reporting across tenants needs a separate pipeline
* Bad, because connection counts grow with the number of tenants

## Keeping it true

**CI Gate** — an automated cross-tenant-isolation test suite runs on every PR that touches data-access code, attempting the specific failure mode (tenant A's session reading tenant B's data, and a request to each ingress that names another tenant through a client-controlled value) and failing the build if it ever succeeds. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry for the multi-tenancy isolation-model decision, not just that ADRs exist as a general practice. **Runtime Enforcement** — where Postgres Row-Level Security (or an equivalent database-native mechanism) is the chosen isolation layer, tenant scoping is enforced by the database itself for every query, including one that bypasses the application's own data-access layer entirely — a control that holds even if a future code change reintroduces the exact bug the CI test suite above exists to catch.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `security-posture.multi-tenant-data-isolation-verified` in section 4, Security Posture. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
