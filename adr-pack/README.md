# Production-readiness decision pack

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->

Decisions every production Node.js team should record: 1 scope record to settle first
(what applies to the service), then the 13 checklist items tagged `decision-record`, each as an open
question with its options. Every entry has checkable confirmation rules.
[`pack.json`](pack.json) is the pack, in JSON-ADR v1; [`madr/`](madr/) previews each entry.

| # | Decision to record | Options |
|---|---|---|
| 1 | [Which laws and compliance frameworks apply to this service, and what fact decides each one?](madr/regulatory-scope.md) | A scope table: regulatory drivers, voluntary frameworks, each row yes, no or undetermined |
| 2 | [Which native addons may enter the dependency tree, and must each install from a prebuilt binary?](madr/native-addon-abi-compatibility-verified-across-node-upgrades.md) | Any, tracked by the inventory · A reviewed allow-list, prebuilt binaries only · A reviewed allow-list, compiled in a build stage |
| 3 | [How do services run TypeScript: through Node's native type stripping, or a build step?](madr/node-native-typescript-type-stripping-deliberate.md) | Native type stripping (run `.ts` files directly with Node) · A build step (`tsc`, `esbuild` or `swc`) |
| 4 | [Is the codebase written as ES modules or CommonJS, and does anything it publishes ship both formats?](madr/module-system-esm-or-commonjs-deliberate.md) | ES modules · CommonJS · Both formats, for a published library |
| 5 | [Do the services and packages live in one repository, or in one repository each?](madr/monorepo-vs-polyrepo-deliberate-choice.md) | Monorepo · Polyrepo |
| 6 | [Which single package manager does the repository use, and what stops a second one being used?](madr/single-package-manager-enforced.md) | npm · pnpm · Yarn |
| 7 | [How are financial amounts represented, and which rounding mode applies?](madr/money-arithmetic-uses-integer-minor-units-or-decimal-library.md) | Integer minor units · One arbitrary-precision decimal library |
| 8 | [Which roles and account types must use phishing-resistant MFA?](madr/mfa-required-for-privileged-roles.md) | Every interactive account · A named set of privileged roles |
| 9 | [Which tenant isolation model does the service use, and what enforces it on every query?](madr/multi-tenant-data-isolation-verified.md) | Shared schema with a `tenant_id` column · Schema per tenant · Database per tenant |
| 10 | [Do internal service-to-service calls authenticate both sides with mutual TLS, or only the server with one-way TLS?](madr/mutual-tls-for-internal-service-identity.md) | Mutual TLS through a service mesh · Mutual TLS in application code · One-way TLS, with a recorded rationale |
| 11 | [How does each service use every allocated CPU core: more single-process replicas, or several worker processes inside each container?](madr/multi-core-utilization.md) | Single-process replicas · Worker processes inside each container |
| 12 | [How are services instrumented for tracing: with the OpenTelemetry SDK, a tracing vendor's own agent, or tracing built into the Node.js runtime?](madr/apm-distributed-tracing.md) | The OpenTelemetry SDK · A tracing vendor's agent · Tracing built into the Node.js runtime |
| 13 | [What support backs the Node.js runtime in production, and how is it reached?](madr/node-js-runtime-support-vendor-identified.md) | Community LTS only · A commercial Node.js support contract |
| 14 | [How does the team record architectural decisions so each one is findable by id or link?](madr/architecture-decision-records-adrs.md) | ADRs in each repository · A shared decision repository · A wiki or document system |

## Importing

- **adrctl** (the `adr` agent plugin): `adrctl import <path to this repository or pack.json> --list`,
  then `--select <entries>`. Entries arrive as proposed ADRs with provenance, and
  `adrctl import ... --check` later reports entries this pack has changed.
- **adrs**: `adrs import json pack.json --renumber`. adrs 0.12 keeps only the context, so prefer
  `adrctl import`, which writes files adrs can read.
- **By hand**: copy a preview from `madr/`, number it, and fill in the decision.

## License

The decision pack (`pack.json` and `madr/`) is © NodeSource, licensed under
[CC BY 4.0](../LICENSE-DECISION-PACK) (`CC-BY-4.0`): anyone may share and adapt it, commercially too,
with credit to NodeSource. The rest of the checklist content stays under CC BY-ND 4.0.
