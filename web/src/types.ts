export type Priority = 'critical' | 'important' | 'hardening';

// Only on items tagged decision-record: the choice the item says belongs in an ADR.
export interface DecisionRecord {
  question: string;
  updated: string;
  options: { name: string; description: string; adr_title?: string; pros?: string[]; cons?: string[] }[];
}

export interface ChecklistItem {
  id: string;
  priority: Priority;
  title: string;
  description: string;
  decision_record?: DecisionRecord;
  rule: string;
  applies_if: string | null; // the condition's sentence, resolved by scripts/build-data.mjs
  condition: string | null; // the condition id from scripts/facets.js's CONDITIONS
  verify_once: string;
  checks: { check: string; pass_if: string }[];
  observe: {
    mechanisms: string[];
    text: string;
  };
  verify_hook: string;
  compliance: string[];
  owasp_top_10: string[];
  regulatory_frameworks: string[];
  nodesource: { product: string; coverage: 'full' | 'partial' | 'assist'; pitch: string } | null;
  facets: {
    topics: string[];
    roles: string[];
    node_specific: boolean;
    patterns: string[];
  };
}

export interface ChecklistSection {
  id: string;
  number: number;
  title: string;
  intro: string | null;
  items: ChecklistItem[];
}

// A scope record (checklist.yaml's `profiles`): a fact about the service, such as which laws
// apply, that decides how items and their tags apply. Each list is a set of rows to answer.
export interface ScopeProfile {
  id: string;
  title: string;
  question: string;
  updated: string;
  context: string;
  lists: {
    heading: string;
    intro: string;
    tag_field: 'regulatory_frameworks' | 'compliance';
    entries: { name: string; applies_when: string; tag_prefix?: string }[];
  }[];
  confirmation: string[];
}

export interface ChecklistDoc {
  schema_version: number;
  preamble_md: string;
  sections: ChecklistSection[];
  profiles?: ScopeProfile[];
  appendix_a: unknown;
  appendix_b: unknown;
  appendix_c: unknown;
  appendix_d: unknown;
  appendix_e: unknown;
}

export type PriorityFilter = 'all' | Priority;

export interface Symptom {
  id: string;
  title: string;
  aliases: string[];
  how_to_know: string[];
  likely_causes: string[];
  next_steps: string[];
  checklist_items: string[];
  nodesource?: { product: string; coverage: 'full' | 'partial' | 'assist'; pitch: string } | null;
}

export interface TroubleshootingDoc {
  schema_version: number;
  preamble_md: string;
  symptoms: Symptom[];
}

export interface GlossaryTerm {
  id: string;
  term: string;
  aliases: string[];
  category: string;
  definition: string;
  learn_more: { label: string; url: string }[];
  case_sensitive?: boolean;
}

export interface GlossaryDoc {
  schema_version: number;
  preamble_md: string;
  terms: GlossaryTerm[];
}
