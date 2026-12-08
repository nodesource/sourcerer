import raw from './troubleshooting.generated.json';
import type { Symptom, TroubleshootingDoc } from '../types';

export const troubleshooting = raw as unknown as TroubleshootingDoc;

// Reverse index: checklist item id -> every symptom that cites it, so a
// checklist item's detail view can show "referenced by" without scanning
// all symptoms on every render.
export const symptomsByChecklistItemId: Map<string, Symptom[]> = (() => {
  const map = new Map<string, Symptom[]>();
  for (const symptom of troubleshooting.symptoms) {
    for (const itemId of symptom.checklist_items) {
      const list = map.get(itemId);
      if (list) list.push(symptom);
      else map.set(itemId, [symptom]);
    }
  }
  return map;
})();
