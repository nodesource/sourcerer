---
status: proposed
date: 2026-10-08
consulted: [security-infosec, architect]
tags: [tls-crypto, networking]
source: urn:nodesource:checklist-item:security-posture.mutual-tls-for-internal-service-identity
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Do internal service-to-service calls authenticate both sides with mutual TLS, or only the server with one-way TLS?

## Context and Problem Statement

Applies when the service makes internal service-to-service calls, typically via a service mesh.

The checklist's rule: Internal service-to-service calls authenticate both sides with mutual TLS, or a citable ADR records the one-way TLS decision.

One-way internal TLS (`security-posture.tls-everywhere-internally-not-just-at-the-edge`) encrypts traffic between services but only proves the server's identity to the client — it does nothing to stop another workload on the same network from calling a service and being treated as legitimate, since the server never verifies who's calling it. Mutual TLS (mTLS) has both sides present and verify a certificate, giving every internal call cryptographic proof of which service is actually calling, not just network-level trust. Implementing this per-service (issuing and rotating certificates in application code) is enough overhead that most teams adopt it via a service mesh (Istio, Linkerd, Consul Connect) that handles certificate issuance, rotation, and enforcement transparently via a sidecar — evaluate that operational complexity against the actual threat this closes (a compromised or rogue workload on the internal network impersonating a legitimate caller) rather than adopting a mesh reflexively or dismissing mTLS as unnecessary without weighing the tradeoff.

## Decision Drivers

* Priority in the production-readiness checklist: important
* OWASP Top 10: A04:2025-Cryptographic Failures

## Considered Options

* Mutual TLS through a service mesh
* Mutual TLS in application code
* One-way TLS, with a recorded rationale

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Determine whether internal service-to-service calls use one-way TLS (encryption only) or mutual TLS (encryption plus service identity verification). Passes if: The mode is identified; if mutual TLS, the item passes.
- If one-way TLS only, look for evidence the choice was deliberately weighed against mutual TLS. Passes if: A decision record shows mutual TLS was considered and rejected with a rationale.
- If one-way TLS only, locate the documenting ADR. Passes if: A specific, citable ADR documents the gap.
- If one-way TLS only, read the ADR against the three decision criteria. Passes if: The ADR addresses whether other workloads share the network, whether services authorize based on the caller's identity, and whether a compliance requirement mandates authenticated service identity.

## Pros and Cons of the Options

### Mutual TLS through a service mesh

A mesh (Istio, Linkerd, Consul Connect) issues, rotates and enforces certificates in a sidecar, so every internal call proves which service is calling. The cost is the operational complexity of running the mesh.

* Good, because certificates are issued and rotated automatically, so they can be short-lived
* Good, because the same identity and policy apply to every service whatever its language, and policies can authorize by calling service
* Bad, because the mesh is another system to run and upgrade, and proxies add latency and resource use
* Bad, because connection problems are harder to debug, because the proxy sits between the application and the network

### Mutual TLS in application code

Each service presents and verifies certificates itself, which means issuing and rotating certificates in application code: enough overhead that most teams adopt a mesh instead.

* Good, because no mesh to run, and it works wherever the services run
* Good, because each service sees the caller's certificate itself and can authorize on it
* Bad, because every service has to load, verify and rotate certificates itself (in Node, `requestCert`, `rejectUnauthorized` and `server.setSecureContext()`), in every language the services use
* Bad, because one service that skips verification silently weakens the whole scheme

### One-way TLS, with a recorded rationale

Encrypts traffic but proves only the server's identity, so another workload on the network can call a service and be treated as legitimate. The record says whether other workloads share the network, whether services authorize based on the caller's identity, and whether a compliance requirement mandates authenticated service identity.

* Good, because the simplest setup: certificates only on servers, and traffic is still encrypted
* Bad, because any workload that can reach the network can call a service and be treated as legitimate
* Bad, because the caller's identity has to come from somewhere else, such as a token each service validates
* Bad, because a compliance requirement for authenticated service identity is not met

## Keeping it true

**Scheduled Check** — where mTLS is in use, a periodic check confirms certificate rotation is actually happening automatically and a call presenting no certificate or an expired one is genuinely rejected, not silently allowed through a misconfigured mesh policy.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `security-posture.mutual-tls-for-internal-service-identity` in section 4, Security Posture. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
