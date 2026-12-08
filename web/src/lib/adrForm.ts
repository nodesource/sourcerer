// Helpers shared by the decision forms (DecisionToRecord, ScopeRecord).

/** Today's local date as YYYY-MM-DD, an ADR's `date`. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Non-empty entries of a list typed one per line (or comma-separated), minus bullet markers. */
export function split(text: string, separator: string) {
  return text
    .split(separator)
    .map((s) => s.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);
}

// Drafts persist in this browser's localStorage only. Storage can be blocked (a private window,
// site data turned off), so both helpers swallow errors: the form still works, just unsaved.
export function readDraft(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** Saves `value` under `key`, or removes the draft when `value` is null. */
export function writeDraft(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: nothing to do
  }
}
