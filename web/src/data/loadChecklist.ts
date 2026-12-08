import raw from './checklist.generated.json';
import type { ChecklistDoc, ChecklistItem, ChecklistSection } from '../types';

export const checklist = raw as unknown as ChecklistDoc;

export interface FlatItem {
  item: ChecklistItem;
  section: ChecklistSection;
}

export const flatItems: FlatItem[] = checklist.sections.flatMap((section) =>
  section.items.map((item) => ({ item, section }))
);

export const sectionById = new Map(checklist.sections.map((s) => [s.id, s] as const));

export const itemById = new Map(flatItems.map((f) => [f.item.id, f] as const));

// Precomputed once (not per keystroke): everything the search box can match
// against, beyond title + description — compliance, OWASP, regulatory
// frameworks, and every facet value. Lets "GDPR" or "decision-record" find
// an item even though neither string appears in its prose.
export const searchTextById = new Map(
  flatItems.map(({ item }) => {
    const text = [
      item.title,
      item.description,
      ...item.compliance,
      ...item.owasp_top_10,
      ...item.regulatory_frameworks,
      ...item.facets.topics,
      ...item.facets.roles,
      ...item.facets.patterns,
      item.facets.node_specific ? 'node-specific' : '',
    ]
      .join(' ')
      .toLowerCase();
    return [item.id, text] as const;
  })
);
