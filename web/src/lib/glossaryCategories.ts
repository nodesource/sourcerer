// Display labels for glossary categories (which reuse checklist.yaml's
// TOPICS vocabulary — see glossary.yaml's own comment). Kept here rather
// than generated, since it's a small, stable, display-only concern; add a
// new entry when scripts/facets.js's TOPICS gains a value used by a
// glossary term (scripts/validate-glossary.js will fail the root build if a
// term's category isn't in TOPICS, but this map isn't itself validated —
// an unmapped category just falls back to its raw id).
export const CATEGORY_LABELS: Record<string, string> = {
  memory: 'Memory',
  'event-loop-concurrency': 'Event Loop & Concurrency',
  'cpu-performance': 'CPU & Performance',
  networking: 'Networking',
  'tls-crypto': 'TLS & Cryptography',
  'auth-authorization': 'Authentication & Authorization',
  'secrets-management': 'Secrets Management',
  'dependency-supply-chain': 'Dependency & Supply Chain',
  'data-privacy': 'Data & Privacy',
  'containers-infra': 'Containers & Infrastructure',
  'ci-cd': 'CI/CD',
  'observability-logging': 'Observability: Logging',
  'observability-metrics-tracing': 'Observability: Metrics & Tracing',
  'incident-response': 'Incident Response',
  'disaster-recovery': 'Disaster Recovery',
  'testing-qa': 'Testing & QA',
  'api-contracts': 'API Contracts',
  documentation: 'Documentation',
  'ai-agents-automation': 'AI Agents & Automation',
  database: 'Database',
  caching: 'Caching',
  'messaging-queues': 'Messaging & Queues',
  'deployment-release': 'Deployment & Release',
  'compliance-governance': 'Compliance & Governance',
  'vendor-management': 'Vendor Management',
  'rate-limiting-abuse': 'Rate Limiting & Abuse',
  'error-handling': 'Error Handling',
  'input-validation': 'Input Validation',
  'business-metrics': 'Business Metrics',
  'module-tooling': 'Module Tooling',
  'decision-record': 'Decision Records',
};

export function categoryLabel(id: string): string {
  return CATEGORY_LABELS[id] ?? id;
}
