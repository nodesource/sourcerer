import raw from './glossary.generated.json';
import type { GlossaryDoc, GlossaryTerm } from '../types';

export const glossary = raw as unknown as GlossaryDoc;

export const glossaryById = new Map(glossary.terms.map((t) => [t.id, t] as const));

export interface GlossaryMatch {
  start: number;
  end: number;
  termId: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// One alternation of every term's aliases, longest first so e.g. "event loop
// utilization" matches the ELU entry whole rather than matching "event loop"
// (a different term) and leaving "utilization" dangling. Built once at
// module load, not per render.
interface AliasEntry {
  alias: string;
  termId: string;
}
const aliasEntries: AliasEntry[] = glossary.terms.flatMap((t: GlossaryTerm) =>
  t.aliases.map((alias) => ({ alias, termId: t.id }))
);
aliasEntries.sort((a, b) => b.alias.length - a.alias.length);

const aliasToTermId = new Map(aliasEntries.map((e) => [e.alias.toLowerCase(), e.termId] as const));
// Terms flagged `case_sensitive` (acronyms like "WORM" or "EOL" that collide with ordinary words)
// only link when the matched text has exactly one of the term's alias spellings.
const caseSensitiveAliases = new Map<string, Set<string>>(
  glossary.terms
    .filter((t: GlossaryTerm) => t.case_sensitive)
    .map((t: GlossaryTerm) => [t.id, new Set(t.aliases)] as const)
);
const matcher = new RegExp(`\\b(${aliasEntries.map((e) => escapeRegExp(e.alias)).join('|')})\\b`, 'gi');

// Finds every glossary term mentioned in `text`, keeping only the first
// occurrence of each distinct term (later repeats of the same term in the
// same field are left as plain text, to avoid turning a paragraph that says
// "heap" three times into three separate links).
export function findGlossaryMatches(text: string): GlossaryMatch[] {
  const matches: GlossaryMatch[] = [];
  const seenTermIds = new Set<string>();
  matcher.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = matcher.exec(text)) !== null) {
    const termId = aliasToTermId.get(m[0].toLowerCase());
    if (!termId) continue;
    const exact = caseSensitiveAliases.get(termId);
    if (exact && !exact.has(m[0])) continue;
    if (seenTermIds.has(termId)) continue;
    seenTermIds.add(termId);
    matches.push({ start: m.index, end: m.index + m[0].length, termId });
  }
  return matches;
}
