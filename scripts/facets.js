// Single source of truth for every controlled-vocabulary facet on a checklist
// item, and for the conditions an item's applies_if names. Both the validator (validate-facets.js) and any future
// generator/query tool import these lists — a facet value that isn't in its
// list here fails the build, the same safety net troubleshooting.yaml's
// item-id cross-reference already uses. Add a new value here first, then use
// it in checklist.yaml — never the other way around.
'use strict';

const TOPICS = [
  'memory',
  'event-loop-concurrency',
  'cpu-performance',
  'networking',
  'tls-crypto',
  'auth-authorization',
  'secrets-management',
  'dependency-supply-chain',
  'data-privacy',
  'containers-infra',
  'ci-cd',
  'observability-logging',
  'observability-metrics-tracing',
  'incident-response',
  'disaster-recovery',
  'testing-qa',
  'api-contracts',
  'documentation',
  'ai-agents-automation',
  'database',
  'caching',
  'messaging-queues',
  'deployment-release',
  'compliance-governance',
  'vendor-management',
  'rate-limiting-abuse',
  'error-handling',
  'input-validation',
  'business-metrics',
  'module-tooling',
  'decision-record',
];

const ROLES = [
  'architect',
  'security-infosec',
  'sre-oncall',
  'compliance-auditor',
  'privacy-dpo',
  'incident-responder',
  'product-manager',
  'qa-test',
];

const PATTERNS = [
  'multi-tenancy',
  'event-sourcing-cqrs',
  'graphql',
  'serverless',
  'websocket-realtime',
  'monorepo',
  'bff',
  'service-mesh',
  'message-queue-outbox',
  'native-addons',
  'distributed-client',
];

const OWASP_TOP_10 = [
  'A01:2025-Broken Access Control',
  'A02:2025-Security Misconfiguration',
  'A03:2025-Software Supply Chain Failures',
  'A04:2025-Cryptographic Failures',
  'A05:2025-Injection',
  'A06:2025-Insecure Design',
  'A07:2025-Authentication Failures',
  'A08:2025-Software or Data Integrity Failures',
  'A09:2025-Security Logging and Alerting Failures',
  'A10:2025-Mishandling of Exceptional Conditions',
];

// Actual legal/regulatory drivers only — a voluntary attestation framework
// or security standard (SOC 2, ISO 27001, CIS Benchmarks, OWASP ASVS) stays
// in the free-text compliance[] field, not here. The distinction is the
// point: this facet answers "does a real law/regulation require this,"
// which compliance[]'s unstructured mix of standards and regulations can't
// answer on its own.
const REGULATORY_FRAMEWORKS = [
  'GDPR (EU)',
  'HIPAA (US)',
  'PCI-DSS',
  'CCPA/CPRA (California)',
  'ADA Title III (US accessibility)',
  'European Accessibility Act (EU)',
  'Executive Order 14028 / NIST SSDF (US federal software supply chain)',
  'Cyber Resilience Act (EU)',
];

// The NodeSource callout (`nodesource` on an item). `product` names what actually provides the
// capability described; `coverage` says how much of the item it covers, so a partial or
// human-assist offering is never presented as if it were the whole control:
//   full    — provides the item's continuous mechanism for connected processes, no extra tooling
//   partial — covers part of the control or part of its verification; the pitch says which part
//   assist  — helps people perform or diagnose the control (skills, services, training) without
//             itself being the control
// 'NodeSource plugin' is a plugin skill that needs no N|Solid data (a code review, a lint or CI
// recipe), so it's an assist: the team's own CI or code is the control (added 2026-10-10).
const NODESOURCE_PRODUCTS = ['N|Solid', 'NCM', 'ns-benchmark', 'N|Solid in the IDE', 'NodeSource Services', 'NodeSource plugin'];
const NODESOURCE_COVERAGE = ['full', 'partial', 'assist'];

// Applicability conditions (added 2026-11-23). An item's `applies_if` is null, meaning the item
// applies to every production Node service, or one of these ids. Each sentence is one detectable
// condition: the checklist module asks it once, as "Does this hold: <sentence>?", for every item
// it scopes, and the generated files show it as the item's "Applies if". Items share a condition
// only when their conditions mean the same thing. Never make a condition broader, or easier to
// answer "no", than the text it replaced: a wrong "doesn't apply" hides a real gap. A stored
// answer is keyed `condition:<id>`, so keep ids stable: reword a sentence when its meaning holds,
// but give a changed meaning a new id.
const CONDITIONS = {
  'ships-native-addons': 'the deployed dependency tree (production dependencies, or what the bundle or image ships) contains any native addon, direct or transitive',
  'mutations-may-be-retried': "clients or queue consumers may retry the service's mutating operations",
  'multiple-public-services': 'the estate has more than one publicly-reachable service',
  'shared-library-deployed-separately': 'services consume an internal shared library, and the library and its consumers are not always built and deployed from the same commit',
  'has-retired-integrations': 'any integration or feature is documented as retired or deprecated',
  'uses-database': 'the service uses a SQL or NoSQL database',
  'queries-database-with-query-planner': 'the service queries a database that has a query planner, such as a SQL database or a document store like MongoDB',
  'uses-typescript': 'the service is written in TypeScript',
  'runs-typescript-without-build': 'any service runs `.ts` files directly via Node without a build step',
  'spans-multiple-services-or-packages': 'the codebase spans more than one service or package',
  'is-monorepo': 'the repository is a monorepo containing multiple packages',
  'uses-git-hooks': 'the repository configures local git hooks',
  'has-bff-layer': 'the architecture includes a Backend-for-Frontend layer',
  'handles-financial-amounts': 'the service computes, stores, or displays financial amounts',
  'stores-passwords': 'the service stores user passwords',
  'authenticates-users': 'the service authenticates users with sessions or tokens',
  'uses-cookie-auth': 'the service authenticates browser requests with cookies',
  'has-internal-endpoints': 'the service exposes internal-only or admin-only endpoints',
  'uses-non-revocable-sessions': 'the service uses session tokens that cannot be revoked server-side, such as stateless JWTs',
  'offers-account-recovery': 'the service offers password reset or account recovery',
  'has-privileged-accounts': 'the service has interactive user accounts with privileged or administrative roles',
  'issues-api-keys': 'the service issues API keys to external or programmatic clients',
  'accepts-jwts': 'the service accepts JWTs',
  'uses-oauth': 'the service acts as an OAuth client or authorization server',
  'uses-rotated-credentials': 'the service consumes credentials that are rotated automatically',
  'uses-secrets-manager': 'the service uses a secrets manager',
  'uses-cryptographic-keys': 'the service uses cryptographic keys for encryption, key-wrapping, code signing, or token signing',
  'serves-http': 'the service serves HTTP responses',
  'fetches-user-urls': 'the service fetches user-supplied or user-influenced URLs',
  'serves-browsers': 'the service serves HTTP responses to browsers',
  'renders-server-side-html': 'the service renders HTML with a server-side template engine',
  'receives-webhooks': 'the service receives webhooks from external systems',
  'processes-orders-or-payments': 'the service processes checkouts, orders, or payments',
  'is-multi-tenant': 'the service is multi-tenant',
  'spawns-child-processes': 'the service starts child processes',
  'accepts-file-uploads': 'the service accepts file uploads',
  'serves-browser-bundles': 'the service serves bundled JavaScript to browsers',
  'makes-internal-service-calls': 'the service makes internal service-to-service calls, typically via a service mesh',
  'uses-private-packages': 'the service depends on internal or private packages, published to a private registry or linked from a workspace',
  'publishes-npm-packages': 'the repository publishes npm packages',
  'uses-dependency-update-bot': 'the repository uses an automated dependency-update bot such as Dependabot or Renovate',
  'shares-dependencies-across-services': 'the service is part of a multi-service estate or monorepo that shares dependencies',
  'uses-autoscaling': 'the service uses autoscaling',
  'caches-large-strings': 'the service holds large strings or bundles in a long-lived in-memory cache',
  'connects-to-failover-hostnames': 'the service connects to a hostname expected to support failover or load distribution across multiple IPs',
  'holds-long-lived-connections': 'the service holds long-lived TCP connections, such as WebSockets or persistent database/broker connections',
  'persistent-connections-across-instances': 'the service uses WebSockets or other persistent connections and runs more than one instance',
  'uses-database-transactions': 'the service uses database transactions',
  'runs-serverless': 'the service runs on a serverless platform',
  'runs-serverless-or-scale-to-zero': 'the service runs on a serverless or scale-to-zero platform',
  'exposes-job-endpoints': 'the service exposes HTTP endpoints that a scheduler, cron job, or webhook calls to run a job',
  'consumes-queue-messages': 'the service consumes messages from a message queue or broker',
  'runs-scheduled-jobs': 'the service runs scheduled jobs',
  'writes-to-multiple-systems': 'the service runs business operations that write to more than one system in sequence, whether or not through a queue or transactional outbox',
  'depends-on-critical-saas': 'the service depends on a critical third-party SaaS provider',
  'persists-and-publishes': 'the service persists a state change and publishes a corresponding event or message in the same operation',
  'uses-event-sourcing-or-cqrs': 'the service uses event sourcing or CQRS',
  'exposes-external-api': 'the service exposes an API consumed by external clients or customers',
  'exposes-api-contract': 'the service exposes an API contract such as an OpenAPI spec, GraphQL schema, or protobuf definitions',
  'uses-graphql': 'the service uses GraphQL',
  'sends-webhooks': 'the service sends webhooks to customers or partners',
  'talks-to-other-services': 'the service calls, or is called by, other services over an API',
  'has-build-step': 'the production code is built from source by transpiling, bundling, or minifying',
  'stores-personal-data': 'the service stores personal data of users',
  'processes-personal-data': 'the service processes personal data',
  'serves-public-website': 'the service serves a public-facing website or web app',
  'has-data-residency-requirements': 'the service is subject to rules on where its data may be stored or sent (e.g. GDPR limits on transfers out of the EU, or sector-specific residency rules)',
  'runs-in-containers': 'the service runs in containers',
  'runs-on-kubernetes': 'the service runs in Kubernetes',
  'uses-admission-controller': 'the service is deployed as container images to a cluster with an admission controller',
  'has-container-memory-limits': 'the service runs in containers with memory limits',
  'runs-multiple-instances': 'the service runs more than one instance',
  'builds-container-image': 'the service is built into a container image, such as a Docker image',
  'uses-schema-migrations': 'the service uses a database with schema migrations',
  'migrations-build-indexes': "the service's schema migrations create or rebuild indexes on a relational database (PostgreSQL, MySQL, or similar)",
  'uses-feature-flags': 'the service rolls out features via experiments or feature flags',
  'ships-client-software': "the product includes installable software that runs on users' machines, such as a desktop (Electron), mobile, or CLI application",
  'eu-product-with-digital-elements': 'the organization makes a product with digital elements (such as a desktop, mobile, or CLI application, a commercially supplied library, or a device) available on the EU market, or this service is remote data processing that such a product needs to perform one of its functions',
  'team-chooses-os': 'the team chooses the operating system Node.js runs on (hosts, VMs, or container base images), rather than a managed runtime whose provider supplies both',
  'accepts-card-data': 'the service accepts payment card data',
  'is-publicly-reachable': 'the service is reachable on a public-facing domain',
  'has-web-interface': 'the service has a user-facing web interface',
  'uses-ai-coding-agents': 'AI coding agents operate in this repository',
  'uses-llm': 'the application calls or embeds an LLM',
  'exposes-agent-tools': 'the application exposes an MCP server or other tool-calling interface to an agent',
  'uses-third-party-mcp-servers': 'AI agents connect to third-party MCP servers',
  'ai-agents-add-packages': 'AI coding agents suggest or install packages in this repository',
  'ai-agents-write-reports': 'AI agents generate reports, dashboards, or analysis summaries for people to act on',
  'serves-public-content': 'the service serves public-facing content such as docs or marketing pages',
  'exposes-http-api': 'the service exposes an HTTP API',
};

module.exports = { TOPICS, ROLES, PATTERNS, OWASP_TOP_10, REGULATORY_FRAMEWORKS, NODESOURCE_PRODUCTS, NODESOURCE_COVERAGE, CONDITIONS };
