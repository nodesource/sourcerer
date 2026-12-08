// Types for adr-pack.mjs, for the web app's TypeScript. Entries are JSON-ADR v1 ADRs.

export interface PackOption {
  name: string;
  description?: string;
  pros?: string[];
  cons?: string[];
}

export interface PackEntry {
  number: number;
  title: string;
  status: string;
  date: string;
  deciders?: string[];
  consulted?: string[];
  tags?: string[];
  source_uri: string;
  context: string;
  decision_drivers?: string[]; // absent on a profile's scope record
  considered_options?: PackOption[]; // absent on a profile's scope record
  decision?: string;
  consequences?: { positive?: string[]; negative?: string[] };
  confirmation: string;
  custom_sections: Record<string, string>;
  path: string;
}

export interface Pack {
  $schema: string;
  version: string;
  tool: { name: string; version: string };
  repository: { name: string; adr_directory: string };
  adrs: PackEntry[];
}

export interface Decision {
  option: string;
  because: string;
  title: string;
  positive: string[];
  negative: string[];
  deciders: string[];
  accepted: boolean;
  date: string;
}

export type ScopeStatus = 'yes' | 'no' | 'undetermined';

/** The parts of a checklist.yaml profile that withScope reads. */
export interface ScopeProfileShape {
  lists: { heading: string; intro: string; entries: { name: string; applies_when: string }[] }[];
}

export interface ScopeAnswers {
  rows: Record<string, { status: ScopeStatus; why: string }>;
  deciders: string[];
  accepted: boolean;
  date: string;
  reviewBy: string;
}

export type SourceKind = 'checklist-item' | 'profile';

export const SOURCE_URN_PREFIX: Record<SourceKind, string>;
export function sourceUri(kind: SourceKind, id: string): string;
/** Reads urn:nodesource:… and the old urn:sourcerer:…; uri is always the urn:nodesource:… form. */
export function parseSourceUri(uri: unknown): { kind: SourceKind; id: string; uri: string } | null;
export function packFor(doc: unknown, version: string): Pack;
export function withScope(entry: PackEntry, profile: ScopeProfileShape, answers: ScopeAnswers): PackEntry;
export function withDecision(entry: PackEntry, decision: Decision): PackEntry;
export function toMadr(entry: PackEntry, banner?: string): string;
